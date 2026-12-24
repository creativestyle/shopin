// `@core/integration-kit/testing`: what an integration's own tests use to show it holds its category's contract.
import type { CommerceOwner } from '@core/contracts/core/request-providers'
import { ProductResponseSchema } from '@core/contracts/product/product'
import { VariantSaleStatusSchema } from '@core/contracts/product/variant-sale-status'
import {
  ProductCollectionResponseSchema,
  type ProductCollectionResponse,
} from '@core/contracts/product-collection/product-collection'
import { ProductSearchResponseSchema } from '@core/contracts/product-search/product-search'
import { MainNavigationResponseSchema } from '@core/contracts/navigation/main-navigation'
import { PlatformStoreConfigSchema } from '@core/contracts/store-config/store-config'
import {
  CartResponseSchema,
  InsufficientStockError,
} from '@core/contracts/cart/cart'
import { ShippingMethodsResponseSchema } from '@core/contracts/cart/shipping-method'
import {
  PaymentMethodsResponseSchema,
  PaymentResultSchema,
  type PaymentMethodsQuery,
} from '@core/contracts/cart/payment-method'
import {
  isSameAmount,
  type BasicPriceResponse,
} from '@core/contracts/core/basic-price'
import type { ConfirmedPayment } from '@core/contracts/core/data-source-interfaces'
import { CustomerResponseSchema } from '@core/contracts/customer/customer'
import {
  AddressResponseSchema,
  AddressesResponseSchema,
} from '@core/contracts/customer/address'
import {
  OrderResponseSchema,
  OrdersResponseSchema,
  type OrderResponse,
} from '@core/contracts/order/order'
import { WishlistResponseSchema } from '@core/contracts/wishlist/wishlist'
import type { Identity } from '@core/contracts/auth/identity'
import { SocialProviderSchema } from '@core/contracts/auth/social-sign-in'
import type { PortServices } from './index'

interface Schema {
  safeParse(value: unknown): {
    success: boolean
    error?: { issues: { path: PropertyKey[]; message: string }[] }
  }
}

/** A commerce port's services, and how to make them act for an owner, as the BFF session does. */
export interface CommerceContractTarget {
  services: PortServices['commerce']
  actAs(owner: CommerceOwner): void
  /** A code the platform accepts; without one, the discount methods are not called */
  discountCode?: string
  /**
   * A product whose shown variant tracks stock with some left, fewer than CART_LINE_ITEM_MAX_QUANTITY (the page shows
   * no more); without one, the stock checks are not run. The checks leave its stock as they found it
   */
  limitedStockSlug?: string
  /** Ships and delivers an order, as the back office does; without it, createReturn is not called */
  deliverOrder?(orderId: string): Promise<void>
  /** A collection priced otherwise in other currencies, and the shopper's currency; without one, the price checks are skipped */
  currencyPriced?: { slug: string; currency: string }
}

const REFUSED = Symbol('refused')
const VOID: Schema = {
  safeParse: (value) =>
    value === undefined
      ? { success: true }
      : {
          success: false,
          error: {
            issues: [{ path: [], message: 'answers a value, not nothing' }],
          },
        },
}

/** The HTTP status an error carries: Nest's `getStatus()`, or the platform's `statusCode` */
function statusOf(error: unknown): number | undefined {
  const { getStatus, statusCode } = (error ?? {}) as {
    getStatus?: () => number
    statusCode?: number
  }
  return typeof getStatus === 'function' ? getStatus.call(error) : statusCode
}

/** A refusal is an error carrying a 4xx status; anything else is rethrown, so the call is reported */
function refused(error: unknown): typeof REFUSED {
  const status = statusOf(error)
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return REFUSED
  }
  throw error
}

/** One of the order's first line, for a reason */
const returnOf = (order: OrderResponse | null | undefined) => ({
  items: [{ lineItemId: order?.lineItems[0]?.id ?? '', quantity: 1 }],
  reason: 'damaged' as const,
})

/** Fails the call it is in: a write that answered a valid shape but did not take effect */
function expect(holds: boolean | undefined, what: string): void {
  if (!holds) {
    throw new Error(what)
  }
}

const ADDRESS = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  email: 'contract@example.com',
}

/** Runs `call`, adds what its answer breaks in `schema` or what it threw to `problems`, and passes the answer on */
const checker =
  (problems: string[]) =>
  async <T>(
    name: string,
    schema: Schema | undefined,
    call: () => Promise<T>
  ): Promise<T | undefined> => {
    try {
      const value = await call()
      const issues = schema?.safeParse(value).error?.issues ?? []
      for (const issue of issues) {
        problems.push(`${name}: ${issue.path.join('.')} ${issue.message}`)
      }
      return value
    } catch (error) {
      problems.push(
        `${name} threw: ${error instanceof Error ? error.message : String(error)}`
      )
      return undefined
    }
  }

type CatalogServices = Pick<
  PortServices['commerce'],
  | 'storeConfigService'
  | 'navigationService'
  | 'productCollectionService'
  | 'productService'
  | 'productSearchService'
>
const PAGE = 12
/** Smaller than a test catalog (an integration's fake API may hold only 3 products), so a service that drops the
 * limit is seen */
const COLLECTION_PAGE = 2
/** An id no product has */
const NO_SUCH_PRODUCT = 'zzz-contract-no-such-product'

/** The catalog reads: a collection from the navigation, its first product, a search for it. Answers that product */
async function catalog(check: ReturnType<typeof checker>, s: CatalogServices) {
  await check('getStoreConfig', PlatformStoreConfigSchema, async () => {
    const answer = await s.storeConfigService.getStoreConfig()
    // the schema names a missing list; the checkout shipping address offers only the shipping countries, billing
    // addresses and the address book the project countries
    if (PlatformStoreConfigSchema.safeParse(answer).success) {
      const { shippingCountries, projectCountries } = answer
      expect(
        shippingCountries.length > 0 &&
          shippingCountries.every((code) => projectCountries.includes(code)),
        'no shipping country, or one the project does not list'
      )
    }
    return answer
  })
  const navigation = await check(
    'getNavigation',
    MainNavigationResponseSchema,
    () => s.navigationService.getNavigation()
  )
  // the first navigation entry that lists a product
  const collection = await check(
    'getProductCollection',
    ProductCollectionResponseSchema,
    async () => {
      const slugs = (navigation?.items ?? []).map((item) =>
        item.href.split('/').filter(Boolean).at(-1)
      )
      // an entry that is no collection (it throws) or lists nothing: the next one; the last answer is checked
      let last: unknown
      for (const slug of slugs) {
        try {
          const found = await s.productCollectionService.getProductCollection(
            slug ?? '',
            1,
            COLLECTION_PAGE
          )
          if (found.productList.length) {
            return found
          }
          last = found
        } catch (error) {
          last = error
        }
      }
      if (last instanceof Error) {
        throw last
      }
      return last as ProductCollectionResponse | undefined
    }
  )
  if (collection?.productList.length) {
    await check('getProductCollection', undefined, async () =>
      expect(
        collection.productList.length <= COLLECTION_PAGE &&
          collection.total >= collection.productList.length,
        `a page of more than ${COLLECTION_PAGE} products, or more than its total`
      )
    )
  }
  const listed = collection?.productList[0]
  if (listed) {
    await check('getProduct', ProductResponseSchema, async () => {
      const found = await s.productService.getProduct(listed.slug)
      expect(
        !!(found.product.id && found.product.name),
        'a product without id or name'
      )
      return found
    })
    await check('getSaleStatus', VariantSaleStatusSchema.array(), async () => {
      const statuses = await s.productService.getSaleStatus([
        { productId: NO_SUCH_PRODUCT },
        { productId: listed.id },
      ])
      expect(
        statuses.length === 2 &&
          statuses[0]?.sold === false &&
          statuses[1]?.sold === true,
        'not an unknown product unsold and the listed one sold, in the order asked'
      )
      return statuses
    })
    await check('searchProducts', ProductSearchResponseSchema, () =>
      s.productSearchService.searchProducts({ query: listed.name, limit: PAGE })
    )
    await catalogSlugs(check, s, listed.slug)
  }
  return listed
}

/** A slug no product and no category has */
const NO_SUCH_SLUG = 'contract-no-such-slug'

/** Unknown slugs answer 404, and the listed product opens under the slug its card links */
async function catalogSlugs(
  check: ReturnType<typeof checker>,
  { productService, productCollectionService }: CatalogServices,
  listedSlug: string
) {
  const reads: Record<string, () => Promise<unknown>> = {
    getProduct: () => productService.getProduct(NO_SUCH_SLUG),
    getProductCollection: () =>
      productCollectionService.getProductCollection(NO_SUCH_SLUG, 1, PAGE),
  }
  for (const [name, read] of Object.entries(reads)) {
    await check(name, undefined, async () => {
      const got = await read().then(
        () => 'an answer',
        (error: unknown) => {
          refused(error)
          return `status ${statusOf(error)}`
        }
      )
      expect(
        got === 'status 404',
        `an unknown slug gets ${got}, not status 404`
      )
    })
  }
  await check('getProduct', undefined, async () => {
    // Only a slug a card gave: a platform may answer another one for a slug it replaced (a store's tailoring)
    const { product } = await productService.getProduct(listedSlug)
    expect(product.slug === listedSlug, 'a product under another slug')
  })
}

const NO_PRODUCT = 'no navigation entry lists a product'

/** More than the currency priced collection holds: all of it on one page */
const WHOLE_COLLECTION = 100

/** Whether `values` never go down, or never up when `descending` */
const ordered = (values: number[], descending: boolean) =>
  values.every(
    (value, i) =>
      i === 0 ||
      (descending ? value <= values[i - 1]! : value >= values[i - 1]!)
  )

/** The collection's price range, price sort and sale filter follow the prices its cards show, in the shopper's currency */
async function currencyPrices(
  check: ReturnType<typeof checker>,
  collections: CatalogServices['productCollectionService'],
  { slug, currency }: { slug: string; currency: string }
) {
  const list = (sort?: 'price-asc' | 'price-desc', saleOnly = false) =>
    collections.getProductCollection(
      slug,
      1,
      WHOLE_COLLECTION,
      sort,
      undefined,
      saleOnly
    )
  const all = await check('getProductCollection', undefined, async () => {
    const found = await list()
    const prices = found.productList.map((card) => card.price)
    expect(
      found.productList.length > 1 &&
        found.total === found.productList.length &&
        prices.every(Boolean),
      'the currency priced collection is not listed whole, each card with a price'
    )
    expect(
      prices.every((price) => price?.currency === currency),
      `cards priced in another currency than ${currency}`
    )
    return found
  })
  const cards = all?.productList ?? []
  if (!all || cards.length < 2) {
    return
  }
  const shown = (card: (typeof cards)[number]) =>
    card.price?.discountedPriceInCents ?? card.price?.regularPriceInCents ?? 0
  await check('getProductCollection', undefined, async () => {
    const range = all.priceRange
    // A range without currency or decimal places takes the store's currency and its ISO 4217 ones
    expect(
      !!range &&
        (range.currency ?? currency) === currency &&
        range.minPriceInCents === Math.min(...cards.map(shown)) &&
        range.maxPriceInCents === Math.max(...cards.map(shown)),
      `a price range other than from the lowest to the highest price the cards show, in ${currency}`
    )
    expect(
      cards.every(
        (card) =>
          range?.fractionDigits === undefined ||
          card.price?.fractionDigits === undefined ||
          card.price.fractionDigits === range.fractionDigits
      ),
      'a price range in other decimal places than the cards'
    )
  })
  for (const sort of ['price-asc', 'price-desc'] as const) {
    await check('getProductCollection', undefined, async () => {
      const sorted = (await list(sort)).productList
      expect(
        sorted.length === cards.length &&
          sorted.every((card) => card.price?.currency === currency) &&
          ordered(sorted.map(shown), sort === 'price-desc'),
        `${sort} does not order the cards by the price they show, in ${currency}`
      )
    })
  }
  await check('getProductCollection', undefined, async () => {
    const onSale = (await list(undefined, true)).productList.map((c) => c.id)
    const discounted = cards
      .filter((card) => card.price?.discountedPriceInCents !== undefined)
      .map((card) => card.id)
    expect(
      discounted.length > 0 &&
        onSale.length === discounted.length &&
        discounted.every((id) => onSale.includes(id)),
      'the sale filter lists other products than those whose card shows a discount'
    )
  })
}

/**
 * A cart of 3 of the product, 2 to one address and 1 to another, each with its own delivery method, then on one
 * address again. Only for a port that has the split methods and a cart that says it is `splittable`.
 */
async function shippingSplit(
  check: ReturnType<typeof checker>,
  carts: PortServices['commerce']['cartService'],
  productId: string
) {
  const { setShippingSplit, setSplitShippingMethod, removeShippingSplit } =
    carts
  const methods = [
    setShippingSplit,
    setSplitShippingMethod,
    removeShippingSplit,
  ]
  if (!setShippingSplit || !setSplitShippingMethod || !removeShippingSplit) {
    // all three or none: with only some, the BFF answers every split notSplittable
    await check('setShippingSplit', undefined, async () =>
      expect(
        methods.every((method) => !method),
        'some of setShippingSplit, setSplitShippingMethod and removeShippingSplit, not all three'
      )
    )
    return
  }
  const next = await check('createCart', CartResponseSchema, () =>
    carts.createCart()
  )
  if (!next?.splittable) {
    return
  }
  const id = next.id
  const added = await check('addToCart', CartResponseSchema, () =>
    carts.addToCart(id, productId, undefined, 3)
  )
  const line = added?.lineItems.find((l) => l.productId === productId)?.id
  if (!line) {
    if (added) {
      await check('addToCart', undefined, async () =>
        expect(false, 'no line of the product to split')
      )
    }
    return
  }
  const split = await check(
    'setShippingSplit',
    CartResponseSchema,
    async () => {
      const cart = await setShippingSplit.call(carts, id, [
        {
          key: 'home',
          address: ADDRESS,
          lines: [{ lineItemId: line, quantity: 2 }],
        },
        {
          key: 'gift',
          address: { ...ADDRESS, city: 'Hamburg' },
          lines: [{ lineItemId: line, quantity: 1 }],
        },
      ])
      const quantities = cart.shippingSplit?.map(({ key, address, lines }) => [
        key,
        address.city,
        lines.find((l) => l.lineItemId === line)?.quantity,
      ])
      expect(
        JSON.stringify(quantities) ===
          JSON.stringify([
            ['home', ADDRESS.city, 2],
            ['gift', 'Hamburg', 1],
          ]),
        'the split does not send 2 to the first address and 1 to the second'
      )
      return cart
    }
  )
  if (!split) {
    return
  }
  for (const key of ['home', 'gift']) {
    const methods = await check(
      'getShippingMethods',
      ShippingMethodsResponseSchema,
      () => carts.getShippingMethods(id, key)
    )
    const shippingMethodId = methods?.shippingMethods[0]?.id ?? ''
    await check('setSplitShippingMethod', CartResponseSchema, async () => {
      const cart = await setSplitShippingMethod.call(
        carts,
        id,
        key,
        shippingMethodId
      )
      expect(
        cart.shippingSplit?.find((s) => s.key === key)?.shippingInfo
          ?.shippingMethodId === shippingMethodId,
        `the address ${key} does not hold its delivery method`
      )
      return cart
    })
  }
  await check('removeShippingSplit', CartResponseSchema, async () => {
    const cart = await removeShippingSplit.call(carts, id)
    expect(!cart.shippingSplit?.length, 'the cart is still split')
    return cart
  })
}

/**
 * The catalog part of the commerce contract: the reads a shop makes before any cart or customer, for a platform
 * the suite may only read from. Returns the problems; none when the catalog holds.
 */
export async function commerceCatalogContract(
  services: CatalogServices
): Promise<string[]> {
  const problems: string[] = []
  const listed = await catalog(checker(problems), services)
  return listed ? problems : [...problems, NO_PRODUCT]
}

/**
 * Returns on a delivered order: a platform may itself refuse a return of an undelivered one, which the BFF never asks
 * for. The BFF checks what may go back; the port records it, at the version the BFF checked.
 */
async function returns(
  check: ReturnType<typeof checker>,
  s: PortServices['commerce'],
  orderId: string,
  {
    deliverOrder,
    actAs,
    owner,
    others,
  }: Required<Pick<CommerceContractTarget, 'deliverOrder' | 'actAs'>> & {
    owner: CommerceOwner
    others: CommerceOwner[]
  }
): Promise<void> {
  await deliverOrder(orderId)
  const delivered = await check('getOrder', OrderResponseSchema, () =>
    s.orderService.getOrder(orderId)
  )
  if (!delivered) {
    return
  }
  // The BFF writes a return at the version it read, and cannot without one
  const version = await check('getOrder', undefined, async () => {
    expect(
      delivered.version !== undefined,
      'a delivered order has no version for a return to be written at'
    )
    return delivered.version ?? 0
  })
  if (version === undefined) {
    return
  }
  for (const owner of others) {
    actAs(owner)
    await check('createReturn', undefined, async () => {
      const returned = await s.orderService
        .createReturn(orderId, version, returnOf(delivered))
        .catch(refused)
      expect(returned === REFUSED, 'another owner returned items of the order')
    })
  }
  actAs(owner)
  const returned = await check(
    'createReturn',
    OrderResponseSchema,
    async () => {
      const after = await s.orderService.createReturn(
        orderId,
        version,
        returnOf(delivered)
      )
      const [item] = after.returnItems
      expect(
        after.returnItems.length === 1 &&
          item?.lineItemId === delivered.lineItems[0]?.id &&
          item?.quantity === 1 &&
          item?.reason === 'damaged' &&
          item?.status === 'requested',
        'not one requested item of the line, with its reason'
      )
      return after
    }
  )
  await check('createReturn', undefined, async () => {
    const stale = await s.orderService
      .createReturn(orderId, version, returnOf(delivered))
      .catch((error: unknown) => error)
    // The BFF retries a ConflictException once; any other error ends the return
    const conflict = stale as { name?: string; getStatus?: () => number }
    expect(
      conflict?.name === 'ConflictException' && conflict.getStatus?.() === 409,
      'a return at a version the order has left is not a ConflictException'
    )
  })
  await check('getOrder', OrderResponseSchema, async () => {
    const read = await s.orderService.getOrder(orderId)
    expect(
      read.returnItems.length === (returned?.returnItems.length ?? 1),
      'the return is not on the order'
    )
    return read
  })
  await check('getOrders', OrdersResponseSchema, async () => {
    const orders = await s.orderService.getOrders({ withReturns: true })
    expect(
      orders.orders.some((o) => o.id === orderId),
      'the returns filter did not list the order with a return'
    )
    return orders
  })
}

/**
 * The commerce contract: a shopper's path through every method of the port (catalog, a guest cart, a customer
 * linked from an outside sign-in with addresses, wishlist and an order), each answer parsed with its contract
 * schema. Returns the problems; none when the port holds.
 */
export async function commerceContract({
  services: s,
  actAs,
  discountCode,
  limitedStockSlug,
  deliverOrder,
  currencyPriced,
}: CommerceContractTarget): Promise<string[]> {
  const problems: string[] = []
  const check = checker(problems)
  const listed = await catalog(check, s)
  if (!listed) {
    return [...problems, NO_PRODUCT]
  }
  if (currencyPriced) {
    await currencyPrices(check, s.productCollectionService, currencyPriced)
  }

  // A new guest and customer each run: the suite may run several times against one platform
  const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  // A guest's cart, through checkout
  actAs({ anonymousId: `contract-guest-${run}` })
  const carts = s.cartService
  const created = await check('createCart', CartResponseSchema, () =>
    carts.createCart()
  )
  if (!created) {
    return problems
  }
  const id = created.id
  const added = await check('addToCart', CartResponseSchema, async () => {
    const cart = await carts.addToCart(id, listed.id, undefined, 1)
    expect(
      cart.lineItems.some((l) => l.productId === listed.id && l.quantity === 1),
      'no line of the product with quantity 1'
    )
    return cart
  })
  const line = added?.lineItems[0]?.id ?? ''
  await check('updateCartItem', CartResponseSchema, async () => {
    const cart = await carts.updateCartItem(id, line, 2)
    expect(
      cart.lineItems.find((l) => l.id === line)?.quantity === 2,
      'the line does not have quantity 2'
    )
    return cart
  })
  if (limitedStockSlug) {
    // The page shows the variant's stock; the cart takes all of it and refuses one more, naming the stock
    const page = await check('getProduct', ProductResponseSchema, async () => {
      const found = await s.productService.getProduct(limitedStockSlug)
      const shown = found.product.variants?.find(
        (v) => v.id === found.product.variantId
      )
      expect(
        (shown?.availableQuantity ?? 0) > 0,
        'the stock product’s shown variant has no stock left, or tracks none'
      )
      return found
    })
    const { id: productId, variantId, variants } = page?.product ?? {}
    const stock = variants?.find((v) => v.id === variantId)?.availableQuantity
    if (productId && stock) {
      const held = async () =>
        (await carts.getCart(id)).lineItems
          .filter((l) => l.productId === productId && l.variantId === variantId)
          .reduce((sum, l) => sum + l.quantity, 0)
      await check('addToCart', CartResponseSchema, () =>
        carts.addToCart(id, productId, variantId, stock)
      )
      await check('addToCart', undefined, async () => {
        const refusal = await carts.addToCart(id, productId, variantId, 1).then(
          () => undefined,
          (error: unknown) => error
        )
        expect(
          refusal instanceof InsufficientStockError &&
            refusal.availableQuantity === stock,
          `one more than the stock (${stock}) is not refused with InsufficientStockError naming it`
        )
        expect((await held()) === stock, 'the refused add changed the cart')
      })
      // The cart becomes an order below, which would take the stock: the next run needs it
      await check('removeCartItem', CartResponseSchema, async () => {
        let cart = await carts.getCart(id)
        for (const line of cart.lineItems.filter(
          (l) => l.productId === productId && l.variantId === variantId
        )) {
          cart = await carts.removeCartItem(id, line.id)
        }
        expect((await held()) === 0, 'the stock line is still in the cart')
        return cart
      })
    }
  }
  await check('getCart', CartResponseSchema, () => carts.getCart(id))
  await check('getCart recalculate', CartResponseSchema, () =>
    carts.getCart(id, { recalculate: true, withInventory: false })
  )
  await check('setShippingAddress', CartResponseSchema, async () => {
    const cart = await carts.setShippingAddress(id, ADDRESS)
    expect(
      cart.shippingAddress?.city === ADDRESS.city,
      'the cart does not hold the address'
    )
    return cart
  })
  await check('setBillingAddress', CartResponseSchema, async () => {
    const cart = await carts.setBillingAddress(id, ADDRESS)
    expect(
      cart.billingAddress?.city === ADDRESS.city,
      'the cart does not hold the billing address'
    )
    return cart
  })
  const methods = await check(
    'getShippingMethods',
    ShippingMethodsResponseSchema,
    () => carts.getShippingMethods(id)
  )
  await check('setShippingMethod', CartResponseSchema, async () => {
    const shippingMethodId = methods?.shippingMethods[0]?.id ?? ''
    const cart = await carts.setShippingMethod(id, { shippingMethodId })
    expect(
      cart.shippingInfo?.shippingMethodId === shippingMethodId,
      'the cart does not hold the shipping method'
    )
    return cart
  })
  if (discountCode) {
    const discounted = await check(
      'addDiscountCode',
      CartResponseSchema,
      async () => {
        const cart = await carts.addDiscountCode(id, discountCode)
        expect(!!cart.discountCodes?.length, 'the cart holds no code')
        return cart
      }
    )
    const code = discounted?.discountCodes?.[0]?.id ?? ''
    await check('removeDiscountCode', CartResponseSchema, async () => {
      const cart = await carts.removeDiscountCode(id, code)
      expect(!cart.discountCodes?.length, 'the code is still on the cart')
      return cart
    })
  }
  await check('setPaymentMethod', CartResponseSchema, () =>
    s.cartPaymentService.setPaymentMethod(id, {
      paymentMethodId: 'contract',
      provider: 'contract',
      paymentMethodName: 'Contract',
    })
  )
  await check('getActiveCart', CartResponseSchema.nullable(), () =>
    carts.getActiveCart()
  )

  // A customer an outside sign-in links, who takes the guest's cart over
  const links = s.customerLinkService
  const identity = {
    provider: 'contract',
    subject: `contract-${run}`,
    email: `contract-${run}@example.com`,
    emailVerified: true,
  }
  const customer = await check('create', undefined, () =>
    links.create(identity, `contract|${run}`)
  )
  if (!customer) {
    return problems
  }
  await check('findByExternalId', undefined, async () => {
    const found = await links.findByExternalId(`contract|${run}`)
    if (found?.id !== customer.id) {
      throw new Error('not the created customer')
    }
  })
  await check('findByEmail', undefined, async () => {
    if (!(await links.findByEmail(identity.email))) {
      throw new Error('not found')
    }
  })
  await check('attachExternalId', undefined, async () => {
    await links.attachExternalId(customer.id, `contract|${run}-second`)
    const found = await links.findByExternalId(`contract|${run}-second`)
    expect(found?.id === customer.id, 'the second id finds no customer')
  })
  await check('adoptGuest', undefined, () =>
    links.adoptGuest(`contract-guest-${run}`, customer.id)
  )
  actAs({ customerId: customer.id })
  await check('adoptGuest', CartResponseSchema, async () => {
    const cart = await carts.getActiveCart()
    expect(cart?.id === id, "the customer's active cart is not the guest's")
    return cart
  })
  // Another guest's cart joins the customer's by `mergeGuestCart`: a shared line at the higher quantity, not the sum
  actAs({ anonymousId: `contract-second-guest-${run}` })
  const second = await check('createCart', CartResponseSchema, async () => {
    const cart = await carts.createCart()
    return await carts.addToCart(cart.id, listed.id, undefined, 3)
  })
  if (second) {
    await check('adoptGuest', undefined, () =>
      links.adoptGuest(`contract-second-guest-${run}`, customer.id)
    )
  }
  actAs({ customerId: customer.id })
  await check('adoptGuest', CartResponseSchema, async () => {
    const cart = await carts.getActiveCart()
    const lines = cart?.lineItems.filter((l) => l.productId === listed.id)
    expect(cart?.id === id, "the guest cart did not join the customer's")
    expect(
      lines?.length === 1 && lines[0]?.quantity === 3,
      'the shared line does not have the higher quantity, 3'
    )
    return cart
  })
  await check('getCurrentCustomer', CustomerResponseSchema, () =>
    s.customerService.getCurrentCustomer()
  )
  await check('updateCustomer', CustomerResponseSchema, async () => {
    const updated = await s.customerService.updateCustomer({
      firstName: 'Ada',
      lastName: 'King',
    })
    expect(
      updated.firstName === 'Ada' && updated.lastName === 'King',
      'the customer does not have the new names'
    )
    return updated
  })

  const addresses = s.customerAddressService
  const address = await check('addAddress', AddressResponseSchema, () =>
    addresses.addAddress(ADDRESS)
  )
  const listedAddress = await check(
    'getAddresses',
    AddressesResponseSchema,
    () => addresses.getAddresses()
  )
  const addressId = address?.id ?? listedAddress?.addresses[0]?.id ?? ''
  await check('updateAddress', AddressResponseSchema, async () => {
    const updated = await addresses.updateAddress({
      ...ADDRESS,
      id: addressId,
      city: 'Hamburg',
    })
    expect(updated.city === 'Hamburg', 'the address is not in Hamburg')
    return updated
  })
  await check('setDefaultShippingAddress', undefined, async () => {
    await addresses.setDefaultShippingAddress(addressId)
    const { defaultShippingAddressId } = await addresses.getAddresses()
    expect(
      defaultShippingAddressId === addressId,
      'not the default shipping address'
    )
  })
  await check('setDefaultBillingAddress', undefined, async () => {
    await addresses.setDefaultBillingAddress(addressId)
    const { defaultBillingAddressId } = await addresses.getAddresses()
    expect(
      defaultBillingAddressId === addressId,
      'not the default billing address'
    )
  })
  await check('deleteAddress', undefined, async () => {
    const extra = await addresses.addAddress({ ...ADDRESS, city: 'Munich' })
    await addresses.deleteAddress(extra.id ?? '')
    const left = await addresses.getAddresses()
    if (left.addresses.some((a) => a.id === extra.id)) {
      throw new Error('the deleted address is still listed')
    }
  })

  const wishlists = s.wishlistService
  const wishlist = await check(
    'getOrCreateWishlist',
    WishlistResponseSchema,
    () => wishlists.getOrCreateWishlist()
  )
  const wishlistId = wishlist?.id ?? ''
  const wished = await check(
    'addToWishlist',
    WishlistResponseSchema,
    async () => {
      const list = await wishlists.addToWishlist(wishlistId, {
        productId: listed.id,
      })
      expect(
        list.items.some((i) => i.product.id === listed.id),
        'the wishlist does not hold the product'
      )
      return list
    }
  )
  await check('getWishlist', WishlistResponseSchema, () =>
    wishlists.getWishlist(wishlistId)
  )
  await check('removeFromWishlist', WishlistResponseSchema, async () => {
    const item = wished?.items[0]?.id ?? ''
    const list = await wishlists.removeFromWishlist(wishlistId, {
      lineItemId: item,
    })
    expect(!list.items.some((i) => i.id === item), 'the item is still listed')
    return list
  })

  // The adopted cart, a payment started at its total and confirmed paid, becomes an order naming that payment
  const total = (await carts.getActiveCart())?.grandTotal
  if (!total) {
    problems.push('getActiveCart: the adopted cart has no total to pay')
    return problems
  }
  const payment = {
    id: `contract-${run}`,
    amount: total,
    status: 'paid' as const,
  }
  // the cart's first attempt: none before it
  await check('startPayment', VOID, () =>
    s.cartPaymentService.startPayment(id, { ...payment, after: undefined })
  )
  await check('getPaymentAttempts', undefined, async () => {
    const attempts = await s.cartPaymentService.getPaymentAttempts(id)
    expect(
      attempts.some((attempt) => attempt.id === payment.id),
      'the started payment is not listed'
    )
  })
  const order = await check('createOrder', OrderResponseSchema, () =>
    s.paidOrderService.createOrder(id, payment)
  )
  await check('findOrder', undefined, async () => {
    const found = await s.paidOrderService.findOrder(id)
    expect(
      found?.order.id === order?.id && found?.paymentId === payment.id,
      'not the order and the payment that paid it'
    )
  })
  await check('getOrder', OrderResponseSchema, async () => {
    const read = await s.orderService.getOrder(order?.id ?? '')
    expect(read.id === order?.id, 'not the order asked for')
    expect(!read.deliveries?.length, 'a new order has a delivery')
    expect(!read.returnItems?.length, 'a new order has a return')
    return read
  })
  // an order is read only by its owner: not by a guest, not by another customer
  const other = await check('create', undefined, () =>
    links.create(
      {
        ...identity,
        subject: `${identity.subject}-other`,
        email: `other-${identity.email}`,
      },
      `contract|${run}-other`
    )
  )
  const others: CommerceOwner[] = [
    { anonymousId: 'contract-other' },
    ...(other ? [{ customerId: other.id }] : []),
  ]
  for (const owner of others) {
    actAs(owner)
    await check('getOrder', undefined, async () => {
      const read = await s.orderService.getOrder(order?.id ?? '').catch(refused)
      expect(read === REFUSED, 'another owner read the order')
    })
    // without an order (createOrder failed) an empty number would filter nothing
    if (order) {
      await check('getOrders', undefined, async () => {
        const found = await s.orderService.getOrders({
          orderNumber: order.orderNumber,
        })
        expect(
          found.total === 0,
          "another owner's order number listed an order"
        )
      })
    }
  }
  actAs({ customerId: customer.id })
  await check('getOrders', OrdersResponseSchema, async () => {
    const orders = await s.orderService.getOrders()
    expect(
      orders.orders.some((o) => o.id === order?.id),
      'the new order is not listed'
    )
    return orders
  })
  // filters match what the list shows: the number and the state
  if (order) {
    await check('getOrders', OrdersResponseSchema, async () => {
      const orders = await s.orderService.getOrders({
        orderNumber: order.orderNumber,
      })
      expect(
        orders.total === 1 && orders.orders[0]?.id === order.id,
        'the order number did not list exactly its order'
      )
      return orders
    })
    await check('getOrders', OrdersResponseSchema, async () => {
      const state = order.orderState
      const orders = await s.orderService.getOrders({ status: state })
      expect(
        orders.orders.some((o) => o.id === order.id) &&
          orders.orders.every((o) => o.orderState === state),
        'the status filter did not list only orders in that state'
      )
      return orders
    })
    // the customer's only order would pass the checks above for filters that do nothing
    await check('getOrders', OrdersResponseSchema, async () => {
      const orders = await s.orderService.getOrders({
        orderNumber: `${order.orderNumber}-none`,
      })
      expect(orders.total === 0, 'an order number no order has listed orders')
      return orders
    })
    await check('getOrders', OrdersResponseSchema, async () => {
      const other = order.orderState === 'Cancelled' ? 'Open' : 'Cancelled'
      const orders = await s.orderService.getOrders({ status: other })
      expect(
        !orders.orders.some((o) => o.id === order.id),
        'the status filter listed an order in another state'
      )
      return orders
    })
    await check('getOrders', OrdersResponseSchema, async () => {
      const orders = await s.orderService.getOrders({ withReturns: true })
      expect(
        !orders.orders.some((o) => o.id === order.id),
        'the returns filter listed an order without a return'
      )
      return orders
    })
  }
  // last: delivering changes the order's state the filters above check
  if (deliverOrder && order) {
    await returns(check, s, order.id, {
      deliverOrder,
      actAs,
      owner: { customerId: customer.id },
      others,
    })
  }
  await check('addLineItems', CartResponseSchema, async () => {
    const next = await carts.createCart()
    const cart = await carts.addLineItems(next.id, [
      { productId: listed.id, quantity: 2 },
      { productId: listed.id, quantity: 1 },
    ])
    const added = cart.lineItems
      .filter((l) => l.productId === listed.id)
      .reduce((sum, l) => sum + l.quantity, 0)
    expect(added === 3, 'not every line added with its quantity')
    return cart
  })
  // one line refused adds none of them
  await check('addLineItems', undefined, async () => {
    const next = await carts.createCart()
    const refused = await carts
      .addLineItems(next.id, [
        { productId: listed.id, quantity: 1 },
        { productId: NO_SUCH_PRODUCT, quantity: 1 },
      ])
      .then(
        () => undefined,
        (error: unknown) => error
      )
    expect(
      (refused as Error | undefined)?.name === 'LineItemNotSoldError',
      'an unknown product is not refused as no longer sold'
    )
    const cart = await carts.getCart(next.id)
    expect(cart.lineItems.length === 0, 'a refused update added lines')
  })
  await check('removeCartItem', CartResponseSchema, async () => {
    const next = await carts.createCart()
    const withItem = await carts.addToCart(next.id, listed.id, undefined, 1)
    const removed = withItem.lineItems[0]?.id ?? ''
    const cart = await carts.removeCartItem(next.id, removed)
    expect(
      !cart.lineItems.some((l) => l.id === removed),
      'the line is still there'
    )
    return cart
  })

  await shippingSplit(check, carts, listed.id)

  // Both need the customer's password at the platform, which a customer linked from an outside sign-in may not
  // have: a refusal is an answer, a returned customer must parse and hold the new email
  const refusedOr = (schema: Schema): Schema => ({
    safeParse: (value) =>
      value === REFUSED ? { success: true } : schema.safeParse(value),
  })
  await check(
    'changeCustomerEmail',
    refusedOr(CustomerResponseSchema),
    async () => {
      const changed = await s.customerService
        .changeCustomerEmail({
          email: 'changed@example.com',
          currentPassword: 'contract-password',
        })
        .catch(refused)
      expect(
        changed === REFUSED || changed.email === 'changed@example.com',
        'the customer does not have the new email'
      )
      return changed
    }
  )
  await check('changeCustomerPassword', refusedOr(VOID), () =>
    s.customerService
      .changeCustomerPassword({
        currentPassword: 'contract-password',
        newPassword: 'contract-password-2',
      })
      .catch(refused)
  )
  return problems
}

/** One call to a platform that never answers, as an integration's client sends it. */
export interface HungCallTarget {
  call(): Promise<unknown>
  /** The integration's `classifyError` */
  classifyError(error: unknown): unknown
  /** The timeout the client documents for this type of call */
  timeoutMs: number
  /** Lets this much time pass (on fake timers) and what is pending settle */
  pass(ms: number): Promise<void>
}

/**
 * A hung platform ends a call exactly at its timeout, as the kind `timeout`, which the BFF answers with 504. Returns
 * the problems; none when the timeout holds.
 */
export async function hungCallContract({
  call,
  classifyError,
  timeoutMs,
  pass,
}: HungCallTarget): Promise<string[]> {
  const ends: unknown[] = []
  void call().then(
    () => ends.push(undefined),
    (error: unknown) => ends.push(error)
  )
  await pass(timeoutMs - 1)
  if (ends.length) {
    return [`ended before its ${timeoutMs} ms`]
  }
  await pass(1)
  if (!ends.length) {
    return [`still open after its ${timeoutMs} ms`]
  }
  const kind = classifyError(ends[0])
  return kind === 'timeout'
    ? []
    : [`ended as ${String(kind)}, not as a timeout`]
}

/**
 * A payment port's services; with `refunds`, a payment paid at the provider is given back too. `methods`: queries and
 * the ids of the methods the provider (its test account) offers for each, in its order; at least two different lists.
 */
export interface PaymentContractTarget {
  services: PortServices['psp']
  methods: { query: PaymentMethodsQuery; ids: string[] }[]
  refunds?: {
    /** Pays the payment at the provider, as the shopper does on its page */
    pay(paymentId: string): Promise<void>
    /** How often the provider gave the payment back (voided or refunded), read from the provider itself */
    givenBack(paymentId: string): Promise<number>
  }
}

const PAYMENT_AMOUNT: BasicPriceResponse = {
  regularPriceInCents: 1990,
  currency: 'EUR',
  fractionDigits: 2,
}

/**
 * The payment contract: methods, a payment that is open until paid and closed when cancelled, and a paid one given
 * back once however often it is asked, still reading as paid or authorized. Returns the problems; none when the port
 * holds.
 */
export async function paymentContract({
  services: { paymentService: payments },
  methods,
  refunds,
}: PaymentContractTarget): Promise<string[]> {
  const problems: string[] = []
  const check = checker(problems)
  const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const cartId = `contract-cart-${run}`

  const lists = new Set(methods.map(({ ids }) => ids.join()))
  if (lists.size < 2) {
    problems.push('methods: name queries the provider answers differently')
  }
  for (const { query, ids } of methods) {
    const asked = `${query.country ?? 'no country'}, ${query.amount.regularPriceInCents} ${query.amount.currency}`
    await check('getPaymentMethods', PaymentMethodsResponseSchema, async () => {
      const answer = await payments.getPaymentMethods(query)
      const offered = answer.paymentMethods.map(({ id }) => id)
      expect(
        offered.join() === ids.join(),
        `offers [${offered.join(', ')}] for ${asked}, not [${ids.join(', ')}]`
      )
      return answer
    })
  }
  const newPayment = () =>
    check('createPayment', undefined, async () => {
      const { paymentId, paymentLink } = await payments.createPayment({
        cartId,
        amount: PAYMENT_AMOUNT,
      })
      expect(typeof paymentId === 'string' && paymentId !== '', 'no payment id')
      expect(URL.canParse(paymentLink), 'the payment link is no URL')
      return paymentId
    })

  const open = await newPayment()
  if (!open) {
    return problems
  }
  await check('getPaymentResult', PaymentResultSchema, async () => {
    const result = await payments.getPaymentResult(open)
    expect(result.cartId === cartId, 'not the cart the payment was made for')
    expect(
      isSameAmount(result.amount, PAYMENT_AMOUNT),
      'not the amount the payment was made for'
    )
    expect(result.status === 'open', 'a new payment is not open')
    return result
  })
  await check('getPaymentResult', undefined, async () => {
    const status = await payments
      .getPaymentResult(`contract-no-such-payment-${run}`)
      .then(() => undefined, statusOf)
    expect(status === 404, 'an unknown payment is not refused with 404')
  })
  await check('cancelOrRefundPayment', undefined, async () => {
    const unpaid: ConfirmedPayment = {
      id: open,
      amount: PAYMENT_AMOUNT,
      status: 'paid',
    }
    const answer = await payments.cancelOrRefundPayment(unpaid).catch(refused)
    expect(answer === REFUSED, 'gave back a payment nobody paid')
  })
  await check('cancelPayment', undefined, async () => {
    expect(await payments.cancelPayment(open), 'the open payment is not closed')
    const { status } = await payments.getPaymentResult(open)
    expect(
      status === 'cancelled' || status === 'failed',
      'the closed payment can still pay'
    )
  })

  if (!refunds) {
    return problems
  }
  const paid = await newPayment()
  if (!paid) {
    return problems
  }
  const confirmed = await check(
    'getPaymentResult',
    PaymentResultSchema,
    async () => {
      await refunds.pay(paid)
      const result = await payments.getPaymentResult(paid)
      expect(
        result.status === 'paid' || result.status === 'authorized',
        'the paid payment is neither paid nor authorized'
      )
      return result
    }
  )
  if (confirmed?.status !== 'paid' && confirmed?.status !== 'authorized') {
    return problems
  }
  const payment: ConfirmedPayment = {
    id: paid,
    amount: confirmed.amount,
    status: confirmed.status,
  }
  const done = payment.status === 'paid' ? 'refunded' : 'cancelled'
  await check('cancelOrRefundPayment', undefined, async () => {
    // Once, then twice at the same moment: a return and a notification
    const answers = [
      await payments.cancelOrRefundPayment(payment),
      ...(await Promise.all([
        payments.cancelOrRefundPayment(payment),
        payments.cancelOrRefundPayment(payment),
      ])),
    ]
    expect(
      answers.every((answer) => answer === done),
      `a ${payment.status} payment is not answered ${done} every time`
    )
    const times = await refunds.givenBack(paid)
    expect(times > 0, 'gave nothing back')
    expect(times === 1, `gave the payment back ${times} times`)
  })
  await check('getPaymentResult', undefined, async () => {
    const { status } = await payments.getPaymentResult(paid)
    expect(
      status === payment.status,
      `a ${payment.status} payment given back reads as ${status}`
    )
  })
  return problems
}

/**
 * An auth port's services. `consent` signs in on the provider's page at `url` (`start`'s answer) as a test account
 * whose e-mail address the provider verified or not (the same account each time for the same answer), and answers
 * that address and the query the provider sent the shopper back with. Needed only when the port declares providers.
 */
export interface SocialSignInContractTarget {
  services: PortServices['auth']
  consent?(
    url: string,
    account: { emailVerified: boolean }
  ): Promise<{ email: string; params: Record<string, string> }>
}

/**
 * The social sign-in contract: the providers the port declares, and for each a sign-in whose e-mail the provider
 * verified and one whose it did not, each identity reporting it as the provider does, the same subject at the next
 * sign-in, and an answer that signs in once. A handover names the customer the shop linked. A port that declares no
 * provider holds it. Returns the problems; none when the port holds.
 */
export async function socialSignInContract({
  services,
  consent,
}: SocialSignInContractTarget): Promise<string[]> {
  const problems: string[] = []
  const check = checker(problems)
  const social = services.socialSignInService
  const providers =
    social &&
    (await check('providers', SocialProviderSchema.array(), async () => [
      ...social.providers,
    ]))
  if (!social || !providers?.length) {
    return problems
  }
  if (new Set(providers.map(({ id }) => id)).size < providers.length) {
    problems.push('providers: two providers share an id')
  }
  if (!consent) {
    problems.push(
      'consent: the port declares providers, so the target needs it'
    )
    return problems
  }
  const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  let states = 0
  await check('start', undefined, async () => {
    const answer = await social
      .start({
        provider: `contract-no-such-provider-${run}`,
        redirectUri: 'https://shop.example/sign-in/social/none',
        state: `contract-state-${run}`,
      })
      .catch(refused)
    expect(
      answer === REFUSED,
      'starts a sign-in with a provider it does not declare'
    )
  })

  for (const { id } of providers) {
    const redirectUri = `https://shop.example/sign-in/social/${id}`
    const customerId = `contract-customer-${run}`
    const signIn = async (emailVerified: boolean) => {
      const state = `contract-state-${run}-${++states}`
      const { url, verifier } = await social.start({
        provider: id,
        redirectUri,
        state,
      })
      expect(
        typeof url === 'string' && url !== '',
        'gives no URL to send the shopper to'
      )
      const { email, params } = await consent(url, { emailVerified })
      expect(params.state === state, 'the provider sends back another state')
      const request = { provider: id, redirectUri, params, verifier }
      const linked: Identity[] = []
      const link = async (identity: Identity) => {
        linked.push(identity)
        return customerId
      }
      const result = await social.complete(request, link)
      expect(result.success, 'does not sign in')
      const { identity } = result
      expect(
        typeof identity?.provider === 'string' &&
          identity.provider !== '' &&
          typeof identity.subject === 'string' &&
          identity.subject !== '',
        'reports no provider or subject'
      )
      expect(
        identity.email.toLowerCase() === email.toLowerCase(),
        'reports another e-mail address than the account has'
      )
      expect(
        identity.emailVerified === emailVerified,
        emailVerified
          ? 'reports a verified e-mail address as unverified'
          : 'reports an unverified e-mail address as verified'
      )
      expect(
        !!result.accessToken && !!result.refreshToken && !!result.expiresIn,
        'gives no tokens to keep'
      )
      expect(linked.length <= 1, 'asks for the customer more than once')
      if (result.handover) {
        expect(
          linked.length === 1 &&
            linked[0]!.subject === identity.subject &&
            result.handover.customerId === customerId,
          'hands over another customer than the shop linked'
        )
      }
      const again = await social.complete(request, link).catch(refused)
      expect(again === REFUSED, 'signs in twice with one answer')
      return identity
    }
    const first = await check(`complete (${id}, verified)`, undefined, () =>
      signIn(true)
    )
    await check(`complete (${id}, verified, again)`, undefined, async () => {
      const next = await signIn(true)
      expect(
        !first || next.subject === first.subject,
        'gives the same account another subject at its next sign-in'
      )
    })
    await check(`complete (${id}, unverified)`, undefined, () => signIn(false))
  }
  return problems
}
