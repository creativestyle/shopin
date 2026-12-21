import { Logger } from '@nestjs/common'
import { getLocale } from '@config/constants'
import type {
  CartResponse,
  BillingAddressResponse,
  ShippingAddressResponse,
  LineItemResponse,
  DiscountCodeResponse,
  LineItemVariantAttributeResponse,
} from '@core/contracts/cart/cart'
import { CART_FIELDS_MAX, CartFieldsSchema } from '@core/contracts/cart/cart'
import { AddressBaseSchema } from '@core/contracts/address/address-base'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import type { PaymentAttempt } from '@core/contracts/core/data-source-interfaces'
import type { LocalizedStringApiResponse } from '../schemas/localized-string'
import { SHIPPING_METHOD_DELIVERY_TIME_FIELD } from '../schemas/shipping-method-custom'
import { getLocalizedString } from '../helpers/get-localized-string'
import { getLocalizedProductSlug } from '../helpers/get-localized-product-slug'
import { calculateTaxFromCart } from '../helpers/calculate-tax-from-cart'
import { createBasicPrice } from '../helpers/create-basic-price'
import { stringifySelectableAttributeValue } from '../helpers/stringify-selectable-attribute-value'
import { discountCodeReason } from '../helpers/discount-code'
import type { CartApiResponse } from '../schemas/cart'
import { mapVariantsToShopin } from './variants'
import { parseColorPair } from '../helpers/color-utils'
import { cartFields } from '../cart-fields'

const logger = new Logger('CartMapper')

const LINE_ITEM_DISPLAY_ATTRIBUTES = ['color', 'size']

type CartLineItemApiResponse = NonNullable<CartApiResponse['lineItems']>[number]

// Selectable attributes that differ across the expanded product's variants
function mapLineItemVariantAttributes(
  item: CartLineItemApiResponse,
  language: string
): LineItemVariantAttributeResponse[] | undefined {
  const product = item.product?.masterData?.current
  const defs = item.product?.productType?.obj?.attributes
  if (!product?.masterVariant || !defs || !item.variant) {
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

/**
 * Maps API address to contract shipping address
 * Uses Zod schema to validate address fields including salutation
 */
function mapShippingAddress(
  address: CartApiResponse['shippingAddress']
): ShippingAddressResponse | undefined {
  if (!address) {
    return undefined
  }

  // Use AddressBaseSchema directly - Zod handles salutation validation via enum
  // Note: isDefaultShipping and isDefaultBilling are automatically excluded since they're not in the API response
  const result = AddressBaseSchema.safeParse(address)
  return result.success ? result.data : undefined
}

/**
 * Maps API line items to contract line items
 */
export function mapLineItems(
  cart: CartApiResponse,
  language: string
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
      const discountedCents = price?.discounted?.value.centAmount
      const currency = price?.value.currencyCode ?? cart.totalPrice.currencyCode
      // A cart has one currency, and totalPrice is always centPrecision (a line price may be highPrecision)
      const fractionDigits = cart.totalPrice.fractionDigits

      const productSlug = getLocalizedProductSlug(item.product, language)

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
      const variantAttributes = mapLineItemVariantAttributes(item, language)

      return {
        id: item.id,
        productId: item.productId,
        productSlug,
        variantId: item.variant?.id?.toString(),
        sku: item.variant?.sku,
        quantity: item.quantity,
        price: createBasicPrice(regularPriceCents, {
          currency,
          fractionDigits,
          discountedPriceInCents: discountedCents,
        })!,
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
  return (
    lineItems?.reduce(
      (sum, item) =>
        sum +
        // Without totalPrice the subtotal falls back to undiscounted prices.
        (item.totalPrice ? (item.discountedPricePerQuantity ?? []) : []).reduce(
          (itemSum, entry) =>
            itemSum +
            entry.quantity *
              entry.discountedPrice.includedDiscounts.reduce(
                (unitSum, discount) =>
                  unitSum + discount.discountedAmount.centAmount,
                0
              ),
          0
        ),
      0
    ) ?? 0
  )
}

/** Shipping saving from a cart discount; the shipping price keeps the full and the reduced amount. */
export function calculateShippingDiscount(
  shippingInfo: CartApiResponse['shippingInfo']
): number {
  if (!shippingInfo?.discountedPrice) {
    return 0
  }
  return Math.max(
    0,
    shippingInfo.price.centAmount -
      shippingInfo.discountedPrice.value.centAmount
  )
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

/**
 * Maps shipping info from API to contract
 * Only maps if shippingMethod is present to ensure we have a valid ID
 */
function mapShippingInfo(
  shippingInfo: CartApiResponse['shippingInfo'],
  language: string
): CartResponse['shippingInfo'] {
  if (!shippingInfo || !shippingInfo.shippingMethod) {
    return undefined
  }

  return {
    shippingMethodId: shippingInfo.shippingMethod.id,
    shippingMethodName: shippingInfo.shippingMethodName,
    deliveryTime: getLocalizedString(
      shippingInfo.shippingMethod.obj?.custom?.fields?.[
        SHIPPING_METHOD_DELIVERY_TIME_FIELD
      ],
      language
    ),
    price: createBasicPrice(shippingInfo.price.centAmount, {
      currency: shippingInfo.price.currencyCode,
      fractionDigits: shippingInfo.price.fractionDigits,
      discountedPriceInCents: shippingInfo.discountedPrice?.value.centAmount,
    })!,
  }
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
 * A payment attempt's state by its transactions: refund due once the shop marked it (markRefundDue: a Refund or
 * CancelAuthorization for the attempt's own provider id); else paid by a successful Charge or Authorization, whatever
 * refunds came later (a return of goods).
 */
export function attemptState(
  payment: ApiPayment['obj']
): PaymentAttempt['state'] {
  const transactions = payment?.transactions ?? []
  const marked = transactions.some(
    (t) =>
      (t.type === 'Refund' || t.type === 'CancelAuthorization') &&
      t.interactionId !== undefined &&
      t.interactionId === payment?.interfaceId
  )
  if (marked) {
    return 'refundDue'
  }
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
  language: string
): CartResponse {
  const lineItems = mapLineItems(cart, language)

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
    calculateShippingDiscount(cart.shippingInfo) +
    discountOnTotalCents
  const discountCents = totalDiscountCents > 0 ? totalDiscountCents : undefined
  const grandTotalCents =
    cart.taxedPrice?.totalGross.centAmount ?? cart.totalPrice.centAmount

  const currency = cart.totalPrice.currencyCode
  const { fractionDigits } = cart.totalPrice
  const itemCount = calculateItemCount(lineItems)

  const shippingInfo = mapShippingInfo(cart.shippingInfo, language)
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
    discountCodes: mapDiscountCodes(cart.discountCodes),
    grandTotal,
    currency,
    itemCount,
    billingAddress: mapBillingAddress(cart.billingAddress),
    shippingAddress: mapShippingAddress(cart.shippingAddress),
    shippingInfo,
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
