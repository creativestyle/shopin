import { Logger } from '@nestjs/common'
import { getLocale } from '@config/constants'
import type {
  AppliedDiscountResponse,
  CartResponse,
  BillingAddressResponse,
  LineItemResponse,
  DiscountCodeResponse,
  LineItemVariantAttributeResponse,
} from '@core/contracts/cart/cart'
import { CART_FIELDS_MAX, CartFieldsSchema } from '@core/contracts/cart/cart'
import { AddressBaseSchema } from '@core/contracts/address/address-base'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import type { PaymentAttempt } from '@core/contracts/core/data-source-interfaces'
import type { LocalizedStringApiResponse } from '../schemas/localized-string'
import { getLocalizedString } from '../helpers/get-localized-string'
import { calculateTaxFromCart } from '../helpers/calculate-tax-from-cart'
import { createBasicPrice } from '../helpers/create-basic-price'
import { stringifySelectableAttributeValue } from '../helpers/stringify-selectable-attribute-value'
import { discountCodeReason } from '../helpers/discount-code'
import type {
  CartApiResponse,
  LineItemProductApiResponse,
} from '../schemas/cart'
import { mapVariantsToShopin } from './variants'
import { parseColorPair } from '../helpers/color-utils'
import { cartFields } from '../cart-fields'
import {
  calculateShippingDiscount,
  discountPortion,
  mapCartShipping,
  shippingPortions,
} from './cart-shipping'

const logger = new Logger('CartMapper')

const LINE_ITEM_DISPLAY_ATTRIBUTES = ['color', 'size']

type CartLineItemApiResponse = NonNullable<CartApiResponse['lineItems']>[number]

/** The line items' products by id */
export type LineItemProducts = ReadonlyMap<string, LineItemProductApiResponse>

// Selectable attributes that differ across the product's variants
function mapLineItemVariantAttributes(
  item: CartLineItemApiResponse,
  language: string,
  product: LineItemProductApiResponse | undefined
): LineItemVariantAttributeResponse[] | undefined {
  const defs = product?.productType?.obj?.attributes
  if (!product || !defs || !item.variant) {
    return undefined
  }

  const defsByName = Object.fromEntries(defs.map((d) => [d.name, d]))
  const variantId = String(item.variant.id)
  const variantAttributes =
    mapVariantsToShopin(
      [product.masterVariant, ...(product.variants ?? [])],
      language,
      defsByName
    ).find((v) => v.id === variantId)?.attributes ?? {}

  return Object.entries(variantAttributes)
    .filter(([, value]) => value)
    .map(([name, value]) => ({
      name,
      label: getLocalizedString(defsByName[name]?.label, language) ?? name,
      value: parseColorPair(value)?.label ?? value,
    }))
}

/**
 * Maps API address to contract billing address
 * Uses Zod schema to validate address fields including salutation
 */
function mapBillingAddress(
  address: CartApiResponse['billingAddress']
): BillingAddressResponse | undefined {
  if (!address) {
    return undefined
  }

  // Use AddressBaseSchema directly - Zod handles salutation validation via enum
  // Note: isDefaultShipping and isDefaultBilling are automatically excluded since they're not in the API response
  const result = AddressBaseSchema.safeParse(address)
  return result.success ? result.data : undefined
}

/** The cart discounts on a line. Without totalPrice nothing is deducted yet. */
function linePortions(item: CartLineItemApiResponse) {
  return (
    item.totalPrice ? (item.discountedPricePerQuantity ?? []) : []
  ).flatMap(({ quantity, discountedPrice }) =>
    discountedPrice.includedDiscounts.map((d) => discountPortion(d, quantity))
  )
}

/** The line at its full unit price. A highPrecision one is rounded once, for the whole line, as commercetools does. */
function fullLineCents(
  { price, quantity }: CartLineItemApiResponse,
  fractionDigits: number,
  roundingMode = 'HalfEven'
): number {
  if (price?.value.preciseAmount === undefined) {
    return (price?.value.centAmount ?? 0) * quantity
  }
  // BigInt: the product can pass the largest safe integer
  const precise = BigInt(price.value.preciseAmount) * BigInt(quantity)
  const unit = 10n ** BigInt(price.value.fractionDigits - fractionDigits)
  const cents = precise / unit
  const twiceRest = (precise % unit) * 2n
  const halfUp =
    roundingMode === 'HalfUp' ||
    (roundingMode === 'HalfEven' && cents % 2n === 1n)
  const up = twiceRest > unit || (twiceRest === unit && halfUp)
  return Number(up ? cents + 1n : cents)
}

/** What the platform charges for the line, next to the full price of its units when that is more. */
function mapLineTotal(
  item: CartLineItemApiResponse,
  money: { currency: string; fractionDigits: number },
  roundingMode?: string
): BasicPriceResponse {
  const full = fullLineCents(item, money.fractionDigits, roundingMode)
  const charged = item.totalPrice?.centAmount ?? full
  return charged < full
    ? createBasicPrice(full, { ...money, discountedPriceInCents: charged })!
    : createBasicPrice(charged, money)!
}

/**
 * Maps API line items to contract line items
 */
export function mapLineItems(
  cart: CartApiResponse,
  language: string,
  products?: LineItemProducts
): LineItemResponse[] {
  return (
    cart.lineItems?.map((item) => {
      const name =
        getLocalizedString(
          item.name as LocalizedStringApiResponse | undefined,
          language
        ) || 'Unknown Product'

      const price = item.price
      const regularPriceCents = price?.value.centAmount ?? 0
      // Where the cart discount won over the product discount, the line is not charged the product discount's price
      const discountedCents =
        cart.discountTypeCombination?.chosenDiscountType === 'CartDiscount' &&
        linePortions(item).length > 0
          ? undefined
          : price?.discounted?.value.centAmount
      const currency = price?.value.currencyCode ?? cart.totalPrice.currencyCode
      // A cart has one currency, and totalPrice is always centPrecision (a line price may be highPrecision)
      const fractionDigits = cart.totalPrice.fractionDigits

      const productSlug = getLocalizedString(item.productSlug, language)
      const slugByLocale = Object.fromEntries(
        Object.entries(item.productSlug ?? {}).filter(([, slug]) => slug)
      )

      const attributes: Record<string, string> = {}
      for (const attr of item.variant?.attributes ?? []) {
        if (!LINE_ITEM_DISPLAY_ATTRIBUTES.includes(attr.name.toLowerCase())) {
          continue
        }
        const value = stringifySelectableAttributeValue(attr.value, language)
        if (value) {
          attributes[attr.name] = value
        }
      }
      const variantAttributes = mapLineItemVariantAttributes(
        item,
        language,
        products?.get(item.productId)
      )

      return {
        id: item.id,
        productId: item.productId,
        productSlug,
        ...(Object.keys(slugByLocale).length > 0 && { slugByLocale }),
        variantId: item.variant?.id?.toString(),
        sku: item.variant?.sku,
        quantity: item.quantity,
        price: createBasicPrice(regularPriceCents, {
          currency,
          fractionDigits,
          discountedPriceInCents: discountedCents,
        })!,
        total: mapLineTotal(
          item,
          { currency, fractionDigits },
          cart.priceRoundingMode
        ),
        imageUrl: item.variant?.images?.[0]?.url,
        name,
        attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
        variantAttributes: variantAttributes?.length
          ? variantAttributes
          : undefined,
        ...(item.lineItemMode === 'GiftLineItem' && { isGift: true }),
      }
    }) || []
  )
}

/**
 * Calculates subtotal from line items
 * Uses totalPrice if available, otherwise calculates from unit price * quantity
 */
export function calculateLineItemsSubtotal(
  lineItems: CartApiResponse['lineItems']
): number {
  return (
    lineItems?.reduce((sum, item) => {
      if (item.totalPrice) {
        return sum + item.totalPrice.centAmount
      }
      const unitPrice = item.price?.value.centAmount ?? 0
      return sum + unitPrice * item.quantity
    }, 0) ?? 0
  )
}

/** Sum of cart discounts CT has already deducted from line item totals. */
export function calculateLineItemsDiscount(
  lineItems: CartApiResponse['lineItems']
): number {
  return (lineItems ?? [])
    .flatMap(linePortions)
    .reduce((sum, { cents }) => sum + cents, 0)
}

/** The applied discounts, each once per target with all it took off there; a name needs DISCOUNT_EXPAND. */
function mapDiscounts(
  cart: CartApiResponse,
  language: string
): AppliedDiscountResponse[] | undefined {
  const { currencyCode: currency, fractionDigits } = cart.totalPrice
  const portions = {
    items: (cart.lineItems ?? []).flatMap(linePortions),
    shipping: shippingPortions(cart),
    total: (cart.discountOnTotalPrice?.includedDiscounts ?? []).map((d) =>
      discountPortion(d)
    ),
  }
  const discounts = (['items', 'shipping', 'total'] as const).flatMap(
    (target) => {
      const ids = new Set(portions[target].map(({ discount }) => discount?.id))
      return [...ids].flatMap((id) => {
        const parts = portions[target].filter((p) => p.discount?.id === id)
        const cents = parts.reduce((sum, part) => sum + part.cents, 0)
        const name = getLocalizedString(parts[0]?.discount?.obj?.name, language)
        const amount = { regularPriceInCents: cents, currency, fractionDigits }
        return id && cents > 0 ? [{ id, name, target, amount }] : []
      })
    }
  )
  return discounts.length > 0 ? discounts : undefined
}

/**
 * Calculates subtotal from custom line items
 */
export function calculateCustomLineItemsSubtotal(
  customLineItems: CartApiResponse['customLineItems']
): number {
  return (
    customLineItems?.reduce(
      (sum, item) => sum + item.totalPrice.centAmount,
      0
    ) ?? 0
  )
}

/**
 * Calculates total item count from line items
 */
export function calculateItemCount(lineItems: LineItemResponse[]): number {
  return lineItems.reduce((sum, item) => sum + item.quantity, 0)
}

type ApiPayment = NonNullable<
  NonNullable<CartApiResponse['paymentInfo']>['payments']
>[number]

/**
 * Money is charged only by a successful Charge; a successful Authorization merely reserves it. `failed` only
 * when nothing succeeded and the latest attempt failed: a retry after a decline is pending again, and so is a
 * failed charge on money still authorized.
 */
function paymentStatus(
  transactions: NonNullable<ApiPayment['obj']>['transactions']
): NonNullable<CartResponse['paymentInfo']>['status'] {
  if (transactions?.some((t) => t.type === 'Charge' && t.state === 'Success')) {
    return 'paid'
  }
  const nothingSucceeded = !transactions?.some((t) => t.state === 'Success')
  return nothingSucceeded && transactions?.at(-1)?.state === 'Failure'
    ? 'failed'
    : 'pending'
}

/**
 * The shop's refund-due mark (markRefundDue): a Refund or CancelAuthorization for the attempt's own provider id, not
 * withdrawn (Failure: the payment paid the order after all).
 */
export function refundMark(payment: ApiPayment['obj']) {
  return payment?.transactions?.find(
    (t) =>
      (t.type === 'Refund' || t.type === 'CancelAuthorization') &&
      t.interactionId !== undefined &&
      t.interactionId === payment.interfaceId &&
      t.state !== 'Failure'
  )
}

/**
 * A payment attempt's state by its transactions: refund due once the shop marked it (refundMark), whatever its
 * state; else paid by a successful Charge or Authorization, whatever refunds came later (a return of goods).
 */
export function attemptState(
  payment: ApiPayment['obj']
): PaymentAttempt['state'] {
  if (refundMark(payment)) {
    return 'refundDue'
  }
  const transactions = payment?.transactions ?? []
  return transactions.some(
    (t) =>
      (t.type === 'Charge' || t.type === 'Authorization') &&
      t.state === 'Success'
  )
    ? 'paid'
    : 'started'
}

/** The payment that paid the cart, else its latest (needs `paymentInfo.payments[*]` expanded), as a neutral summary. */
export function mapPaymentInfo(
  paymentInfo: CartApiResponse['paymentInfo'],
  language: string,
  cartTotal: BasicPriceResponse
): CartResponse['paymentInfo'] {
  const payments = paymentInfo?.payments ?? []
  const payment =
    payments.find(({ obj }) => attemptState(obj) === 'paid') ?? payments.at(-1)
  const info = payment?.obj?.paymentMethodInfo ?? payment?.paymentMethodInfo
  if (!payment || !info?.method || !info.paymentInterface) {
    return undefined
  }
  const planned = payment.obj?.amountPlanned

  return {
    method: info.method,
    provider: info.paymentInterface,
    // The storefront stores its descriptions keyed by URL prefix
    name:
      info.name?.[getLocale(language).urlPrefix] ??
      getLocalizedString(info.name, language),
    status: paymentStatus(payment.obj?.transactions),
    amount: planned
      ? createBasicPrice(planned.centAmount, {
          currency: planned.currencyCode,
          fractionDigits: planned.fractionDigits,
        })!
      : cartTotal,
  }
}

/** Needs `discountCodes[*].discountCode` expanded; CT returns only a reference id otherwise. */
export function mapDiscountCodes(
  discountCodes: CartApiResponse['discountCodes']
): DiscountCodeResponse[] | undefined {
  if (!discountCodes?.length) {
    return undefined
  }

  const mapped = discountCodes.flatMap((info) => {
    const code = info.discountCode.obj?.code
    return code
      ? [
          {
            id: info.discountCode.id,
            code,
            applied: info.state === 'MatchesCart',
            ...(info.state !== 'MatchesCart' && {
              reason: discountCodeReason(info.state),
            }),
          },
        ]
      : []
  })

  return mapped.length > 0 ? mapped : undefined
}

export function mapCartToResponse(
  cart: CartApiResponse,
  language: string,
  products?: LineItemProducts
): CartResponse {
  const lineItems = mapLineItems(cart, language, products)

  const lineItemsSubtotalCents = calculateLineItemsSubtotal(cart.lineItems)
  const customLineItemsSubtotalCents = calculateCustomLineItemsSubtotal(
    cart.customLineItems
  )
  // Line item totals are net of cart discounts; add them back so subtotal − discount + shipping = total.
  const lineItemsDiscountCents = calculateLineItemsDiscount(cart.lineItems)
  const subtotalCents =
    lineItemsSubtotalCents +
    lineItemsDiscountCents +
    customLineItemsSubtotalCents

  const taxCents = calculateTaxFromCart(cart)
  // commercetools reports it as one amount, without its share of items and shipping
  const discountOnTotalCents =
    cart.discountOnTotalPrice?.discountedAmount.centAmount ?? 0
  const totalDiscountCents =
    lineItemsDiscountCents +
    calculateShippingDiscount(cart) +
    discountOnTotalCents
  const discountCents = totalDiscountCents > 0 ? totalDiscountCents : undefined
  const grandTotalCents =
    cart.taxedPrice?.totalGross.centAmount ?? cart.totalPrice.centAmount

  const currency = cart.totalPrice.currencyCode
  const { fractionDigits } = cart.totalPrice
  const itemCount = calculateItemCount(lineItems)

  const grandTotal = createBasicPrice(grandTotalCents, {
    currency,
    fractionDigits,
  })!
  // A field the contract refuses is left out, so one bad hook result cannot fail the whole cart
  const fields = Object.fromEntries(
    Object.entries(readCartFields(cart))
      .filter(
        ([name, value]) => CartFieldsSchema.safeParse({ [name]: value }).success
      )
      .slice(0, CART_FIELDS_MAX)
  )

  return {
    id: cart.id,
    version: cart.version,
    lineItems,
    subtotal: createBasicPrice(subtotalCents, { currency, fractionDigits })!,
    tax: createBasicPrice(taxCents, { currency, fractionDigits }),
    discountAmount: createBasicPrice(discountCents, {
      currency,
      fractionDigits,
    }),
    discountOnTotal: createBasicPrice(
      discountOnTotalCents > 0 ? discountOnTotalCents : undefined,
      { currency, fractionDigits }
    ),
    discounts: mapDiscounts(cart, language),
    discountCodes: mapDiscountCodes(cart.discountCodes),
    grandTotal,
    currency,
    itemCount,
    billingAddress: mapBillingAddress(cart.billingAddress),
    ...mapCartShipping(cart, language),
    paymentInfo: mapPaymentInfo(cart.paymentInfo, language, grandTotal),
    fields: Object.keys(fields).length > 0 ? fields : undefined,
  }
}

/** A throwing `read` hook leaves the fields out rather than failing every cart read. */
function readCartFields(
  cart: CartApiResponse
): ReturnType<typeof cartFields.read> {
  try {
    return cartFields.read(cart)
  } catch (error) {
    logger.warn(
      `The cartFields.read hook threw; the cart is read without fields: ${String(error)}`
    )
    return {}
  }
}
