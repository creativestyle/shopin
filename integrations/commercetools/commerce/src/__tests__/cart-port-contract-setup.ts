// What the cart port contract needs from a real commercetools project, found or made there: no variables to set.
import type {
  ByProjectKeyRequestBuilder,
  ProductProjection,
  Type,
} from '@commercetools/platform-sdk'
import { CART_TYPE_KEY } from '../cart-fields'

/** Key prefix of the cart discounts the contract creates and deletes; a leftover one is safe to delete. */
export const CONTRACT_KEY_PREFIX = 'shopin-contract-'

/** The first product whose master variant (what `addToCart` without a variant adds) a cart in `currency` and `country` can price. */
export function pickContractProduct(
  products: readonly ProductProjection[],
  currency: string,
  country: string
): string | undefined {
  return products.find((product) =>
    product.masterVariant.prices?.some(
      (price) =>
        price.value.currencyCode === currency &&
        (!price.country || price.country === country) &&
        !price.customerGroup &&
        !price.channel
    )
  )?.id
}

/** Everything the project lacks for the contract, so one run names all of it. */
export function missingContractPrerequisites(
  project: {
    productId: string | undefined
    cartType: Pick<Type, 'fieldDefinitions'> | undefined
    discountCodes: boolean
  },
  currency: string
): string[] {
  const giftMessage = project.cartType?.fieldDefinitions.find(
    (field) => field.name === 'giftMessage'
  )
  return [
    !project.productId &&
      `a published product whose master variant has a price in ${currency} for every customer`,
    giftMessage?.type.name !== 'String' &&
      `the "${CART_TYPE_KEY}" Type with a giftMessage field of type String, and view_types on the API client`,
    !project.discountCodes &&
      "manage_cart_discounts and manage_discount_codes on the API client of the run (a client of its own, never the BFF's), to create the two test discount codes",
  ].filter((need): need is string => !!need)
}

/**
 * Finds the product and the cart Type and creates two discount codes that stack, as `codes` names them, and the
 * `notYetValid` code, valid from an hour on. Throws one error naming everything missing; `cleanUp` deletes what was
 * created.
 */
export async function prepareContractProject(
  api: ByProjectKeyRequestBuilder,
  {
    codes,
    notYetValid,
    currency,
    country,
  }: {
    codes: readonly string[]
    notYetValid?: string
    currency: string
    country: string
  }
): Promise<{ productId: string; cleanUp: () => Promise<void> }> {
  const created: { codeIds: string[]; discountIds: string[] } = {
    codeIds: [],
    discountIds: [],
  }
  // Deletes all it can (codes before their cart discounts), then names what it could not
  const cleanUp = async () => {
    const failed = [
      ...(await Promise.allSettled(
        created.codeIds.map(async (id) => {
          const code = api.discountCodes().withId({ ID: id })
          const { body } = await code.get().execute()
          await code.delete({ queryArgs: { version: body.version } }).execute()
        })
      )),
      ...(await Promise.allSettled(
        created.discountIds.map(async (id) => {
          const discount = api.cartDiscounts().withId({ ID: id })
          const { body } = await discount.get().execute()
          await discount
            .delete({ queryArgs: { version: body.version } })
            .execute()
        })
      )),
    ].filter((result) => result.status === 'rejected')
    if (failed.length > 0) {
      throw new Error(
        `${failed.length} discount code(s) or cart discount(s) of the run were not deleted: keys start with ${CONTRACT_KEY_PREFIX}`
      )
    }
  }

  // Only a missing resource or scope is a missing prerequisite; any other error (credentials, network) is itself
  const [products, cartType, discountCodes] = await Promise.allSettled([
    api
      .productProjections()
      .search()
      .get({
        queryArgs: {
          priceCurrency: currency,
          priceCountry: country,
          // the search's maximum: the selected price is not a filter
          limit: 500,
        },
      })
      .execute()
      .then(({ body }) => body.results),
    api
      .types()
      .withKey({ key: CART_TYPE_KEY })
      .get()
      .execute()
      .then(({ body }) => body)
      .catch(unless(404, undefined)),
    createStackingCodes(api, codes, notYetValid, currency, created).then(
      () => true,
      unless(403, false)
    ),
  ])
  const unexpected = [products, cartType, discountCodes].find(
    (result) => result.status === 'rejected'
  )
  if (unexpected || products.status === 'rejected') {
    await cleanUp().catch(() => undefined)
    throw unexpected?.reason
  }
  const productId = pickContractProduct(products.value, currency, country)
  const missing = missingContractPrerequisites(
    {
      productId,
      cartType: cartType.status === 'fulfilled' ? cartType.value : undefined,
      discountCodes:
        discountCodes.status === 'fulfilled' && discountCodes.value,
    },
    currency
  )
  if (missing.length > 0 || !productId) {
    // The prerequisites are the message; a leftover expires by itself
    await cleanUp().catch(() => undefined)
    throw new Error(
      `The commercetools project lacks what the cart contract needs:\n- ${missing.join('\n- ')}`
    )
  }
  return { productId, cleanUp }
}

/** Turns a rejection with `statusCode` into `value`; any other rejection stays one. */
const unless =
  <T>(statusCode: number, value: T) =>
  (error: unknown): T => {
    if ((error as { statusCode?: unknown })?.statusCode === statusCode) {
      return value
    }
    throw error
  }

/**
 * A fixed amount off the line items for each code, far above any product price, so the two together exceed the subtotal
 * and the cart's cap is what shows; `Stacking` lets both apply to one cart. `notYetValid` starts in an hour.
 */
async function createStackingCodes(
  api: ByProjectKeyRequestBuilder,
  codes: readonly string[],
  notYetValid: string | undefined,
  currency: string,
  created: { codeIds: string[]; discountIds: string[] }
) {
  // A run that is killed before it deletes them leaves codes that expire by themselves
  const inAnHour = new Date(Date.now() + 60 * 60 * 1000).toISOString()
  const inTwoHours = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
  const all = notYetValid ? [...codes, notYetValid] : codes
  for (const [index, code] of all.entries()) {
    const later = code === notYetValid
    const validUntil = later ? inTwoHours : inAnHour
    const key = `${CONTRACT_KEY_PREFIX}${code.toLowerCase()}`
    const { body: discount } = await api
      .cartDiscounts()
      .post({
        body: {
          key,
          name: { en: key },
          value: {
            type: 'absolute',
            money: [
              {
                centAmount: 100_000_000,
                currencyCode: currency,
              },
            ],
          },
          cartPredicate: '1=1',
          target: { type: 'lineItems', predicate: '1=1' },
          // Unique in the project, and above the project's own discounts (the higher applies first), so a discount
          // that stops the ones after it cannot keep these from the cart
          sortOrder: `0.99${Date.now()}${index + 1}`,
          requiresDiscountCode: true,
          stackingMode: 'Stacking',
          isActive: true,
          validUntil,
        },
      })
      .execute()
    created.discountIds.push(discount.id)
    const { body: discountCode } = await api
      .discountCodes()
      .post({
        body: {
          key,
          code,
          cartDiscounts: [{ typeId: 'cart-discount', id: discount.id }],
          isActive: true,
          validFrom: later ? inAnHour : undefined,
          validUntil,
        },
      })
      .execute()
    created.codeIds.push(discountCode.id)
  }
}
