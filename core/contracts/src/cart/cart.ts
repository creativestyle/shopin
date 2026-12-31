import { z } from 'zod'
import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import { BasicPriceResponseSchema } from '../core/basic-price'
import {
  AddressBaseSchema,
  AddressRequestSchema,
} from '../address/address-base'

export const LineItemVariantAttributeResponseSchema = z.object({
  name: z.string(),
  label: z.string(),
  value: z.string(),
})

export type LineItemVariantAttributeResponse = z.infer<
  typeof LineItemVariantAttributeResponseSchema
>

export const LineItemResponseSchema = z.object({
  id: z.string(),
  productId: z.string(),
  productSlug: z.string().optional(),
  /** Product slug per RFC 5646 locale, where it differs by language; productSlug is the request language's. */
  slugByLocale: z.record(z.string(), z.string()).optional(),
  variantId: z.string().optional(),
  sku: z.string().optional(),
  quantity: z.number().int().positive(),
  // Of one unit
  price: BasicPriceResponseSchema,
  // Of the whole line. regularPriceInCents: at the full unit price; discountedPriceInCents: what the platform charges, when lower
  total: BasicPriceResponseSchema,
  name: z.string(),
  imageUrl: z.string().optional(),
  attributes: z.record(z.string(), z.string()).optional(),
  // Attributes that tell this variant apart from its siblings, with display labels
  variantAttributes: z.array(LineItemVariantAttributeResponseSchema).optional(),
  maxQuantity: z.number().int().nonnegative().optional(),
  // A line a cart discount added as a gift
  isGift: z.boolean().optional(),
})

export type LineItemResponse = z.infer<typeof LineItemResponseSchema>

/**
 * Billing address schema for cart - uses base address schema
 */
const BillingAddressResponseSchema = AddressBaseSchema

/**
 * Shipping address schema for cart - uses base address schema
 */
const ShippingAddressResponseSchema = AddressBaseSchema

export const ShippingInfoResponseSchema = z
  .object({
    shippingMethodId: z.string(),
    shippingMethodName: z.string().min(1),
    deliveryTime: z.string().optional(),
    // regularPriceInCents: full price; discountedPriceInCents: after a shipping discount
    price: BasicPriceResponseSchema,
    freeAbove: BasicPriceResponseSchema.optional(),
  })
  .optional()

export const SHIPPING_SPLIT_MIN_ADDRESSES = 2
export const SHIPPING_SPLIT_MAX_ADDRESSES = 10

/** A cart line's quantity sent to one address of a split cart. */
export const SplitShippingLineSchema = z.object({
  lineItemId: z.string().min(1),
  quantity: z.number().int().positive().max(CART_LINE_ITEM_MAX_QUANTITY),
})

export type SplitShippingLine = z.infer<typeof SplitShippingLineSchema>

/** Unique in its cart; letters, digits, `-` and `_`, starting with a letter or digit (integrations keep `_` keys for themselves). */
export const SplitShippingKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)

/** One address of a cart shipped to several: its delivery method, once chosen, and the quantities sent there. */
export const SplitShippingResponseSchema = z.object({
  key: SplitShippingKeySchema,
  address: AddressBaseSchema,
  shippingInfo: ShippingInfoResponseSchema,
  lines: z.array(SplitShippingLineSchema),
})

export type SplitShippingResponse = z.infer<typeof SplitShippingResponseSchema>

export const PAYMENT_STATUSES = ['pending', 'paid', 'failed'] as const

/** The cart's payment, as the shopper sees it: `paid` only once money was charged. */
export const PaymentInfoResponseSchema = z
  .object({
    // The chosen payment method's id (paymentMethods[].id), not its type
    method: z.string().min(1),
    provider: z.string().min(1),
    // In the request's language
    name: z.string().optional(),
    status: z.enum(PAYMENT_STATUSES),
    amount: BasicPriceResponseSchema,
  })
  .optional()

export type PaymentInfoResponse = z.infer<typeof PaymentInfoResponseSchema>

/** invalid: unknown code; outOfPeriod: not started yet or ended; notApplicable: does not match the cart. */
export const DISCOUNT_CODE_ERROR_REASONS = [
  'invalid',
  'inactive',
  'outOfPeriod',
  'notApplicable',
  'usedUp',
  'notCombinable',
  'alreadyApplied',
] as const

export const DiscountCodeErrorReasonSchema = z.enum(DISCOUNT_CODE_ERROR_REASONS)

export type DiscountCodeErrorReason = z.infer<
  typeof DiscountCodeErrorReasonSchema
>

/** `id` is the reference needed to remove the code; `code` is what the shopper typed. */
export const DiscountCodeResponseSchema = z.object({
  id: z.string(),
  code: z.string(),
  // False when the code is still on the cart but no longer grants its discount.
  applied: z.boolean(),
  // Why it does not apply; set only when `applied` is false.
  reason: DiscountCodeErrorReasonSchema.exclude([
    'invalid',
    'alreadyApplied',
  ]).optional(),
})

export type DiscountCodeResponse = z.infer<typeof DiscountCodeResponseSchema>

/** A discount the platform applied to the cart, with what it took off. */
export const AppliedDiscountResponseSchema = z.object({
  // The discount's own id, not that of a code that triggered it
  id: z.string(),
  // In the request's language; absent when the platform gives none
  name: z.string().optional(),
  // What it reduces: the lines, shipping, or the cart total (items and shipping together)
  target: z.enum(['items', 'shipping', 'total']),
  amount: BasicPriceResponseSchema,
})

export type AppliedDiscountResponse = z.infer<
  typeof AppliedDiscountResponseSchema
>

export const CART_FIELDS_MAX = 20

/** A cart field's name: what an integration declares and the shopper may send. */
const CartFieldKeySchema = z.string().regex(/^[a-z][A-Za-z0-9]{0,39}$/)

export const CartFieldValueSchema = z.union([
  z.string().max(500),
  z.number().finite(),
  z.boolean(),
])

/** Fields an integration adds to the cart, by name. */
export const CartFieldsSchema = z
  .record(CartFieldKeySchema, CartFieldValueSchema)
  .refine((fields) => Object.keys(fields).length <= CART_FIELDS_MAX)

export type CartFields = z.infer<typeof CartFieldsSchema>

/** `null` removes the field. */
export const SetCartFieldsRequestSchema = z.object({
  fields: z
    .record(CartFieldKeySchema, CartFieldValueSchema.nullable())
    .refine((fields) => {
      const count = Object.keys(fields).length
      return count > 0 && count <= CART_FIELDS_MAX
    }),
})

export type SetCartFieldsRequest = z.infer<typeof SetCartFieldsRequestSchema>

/** An integration's mapper hooks for cart fields, over its platform's raw cart. */
export interface CartFieldHooks<RawCart> {
  /** The fields the shopper may set; the BFF refuses any other name. */
  writable: readonly string[]
  /** The fields the cart answers with: the writable ones and any the integration adds. */
  read(cart: RawCart): CartFields
}

export const CartResponseSchema = z.object({
  id: z.string(),
  version: z.number().optional(),
  lineItems: z.array(LineItemResponseSchema),
  subtotal: BasicPriceResponseSchema,
  tax: BasicPriceResponseSchema.optional(),
  // Every discount: on the items, on shipping and on the cart total
  discountAmount: BasicPriceResponseSchema.optional(),
  // The part of discountAmount taken off the cart total, items and shipping together
  discountOnTotal: BasicPriceResponseSchema.optional(),
  // The discounts behind discountAmount, one entry per discount and target
  discounts: z.array(AppliedDiscountResponseSchema).optional(),
  // Array even though only one code may be active, so relaxing that is not a breaking change.
  discountCodes: z.array(DiscountCodeResponseSchema).optional(),
  grandTotal: BasicPriceResponseSchema,
  currency: z.string(),
  itemCount: z.number().int().nonnegative(),
  billingAddress: BillingAddressResponseSchema.optional(),
  shippingAddress: ShippingAddressResponseSchema.optional(),
  shippingInfo: ShippingInfoResponseSchema,
  // Whether the cart can ship to several addresses (`setShippingSplit`)
  splittable: z.boolean().optional(),
  // Set while the cart ships to several addresses; `shippingInfo` is then unset and the totals hold every address's shipping
  shippingSplit: z.array(SplitShippingResponseSchema).optional(),
  paymentInfo: PaymentInfoResponseSchema,
  fields: CartFieldsSchema.optional(),
})

export type BillingAddressResponse = z.infer<
  typeof BillingAddressResponseSchema
>

export type ShippingAddressResponse = z.infer<
  typeof ShippingAddressResponseSchema
>

export type CartResponse = z.infer<typeof CartResponseSchema>

// The cart version the caller read; a cart written to since then is refused (409)
const CartVersionSchema = z.number().int().nonnegative().optional()

export const AddToCartRequestSchema = z.object({
  productId: z.string().min(1).max(256),
  variantId: z.string().max(255).optional(),
  quantity: z
    .number()
    .int()
    .positive()
    .max(CART_LINE_ITEM_MAX_QUANTITY)
    .default(1),
  version: CartVersionSchema,
})

export type AddToCartRequest = z.infer<typeof AddToCartRequestSchema>

export const UpdateCartItemRequestSchema = z.object({
  lineItemId: z.string(),
  // 0 removes the line
  quantity: z.number().int().nonnegative().max(CART_LINE_ITEM_MAX_QUANTITY),
  version: CartVersionSchema,
})

export type UpdateCartItemRequest = z.infer<typeof UpdateCartItemRequestSchema>

export const RemoveCartItemRequestSchema = z.object({
  lineItemId: z.string(),
  version: CartVersionSchema,
})

export type RemoveCartItemRequest = z.infer<typeof RemoveCartItemRequestSchema>

export const ApplyDiscountCodeRequestSchema = z.object({
  code: z.string().trim().min(1).max(100),
})

export type ApplyDiscountCodeRequest = z.infer<
  typeof ApplyDiscountCodeRequestSchema
>

export const RemoveDiscountCodeRequestSchema = z.object({
  discountCodeId: z.string().trim().min(1).max(100),
})

export type RemoveDiscountCodeRequest = z.infer<
  typeof RemoveDiscountCodeRequestSchema
>

/** Thrown by data-source implementations when a code cannot be applied. */
export class DiscountCodeError extends Error {
  constructor(readonly reason: DiscountCodeErrorReason) {
    super(`Discount code rejected: ${reason}`)
    this.name = 'DiscountCodeError'
  }
}

export const CART_FIELDS_ERROR_REASONS = ['otherType', 'invalidValue'] as const

export type CartFieldsErrorReason = (typeof CART_FIELDS_ERROR_REASONS)[number]

/** Thrown by data-source implementations when the platform refuses cart fields the shopper sent. */
export class CartFieldsError extends Error {
  constructor(readonly reason: CartFieldsErrorReason) {
    super(`Cart fields rejected: ${reason}`)
    this.name = 'CartFieldsError'
  }
}

/** Thrown by `addToCart` when the platform refuses a product or variant that can no longer be bought. */
export class LineItemNotSoldError extends Error {
  constructor(options?: ErrorOptions) {
    super('Product can no longer be bought', options)
    this.name = 'LineItemNotSoldError'
  }
}

/** The BFF's 400 body for an add refused for stock: how many of the variant there are in all, at most CART_LINE_ITEM_MAX_QUANTITY. */
export const InsufficientStockResponseSchema = z.object({
  reason: z.literal('insufficientStock'),
  details: z.object({ availableQuantity: z.number().int().nonnegative() }),
})

export type InsufficientStockResponse = z.infer<
  typeof InsufficientStockResponseSchema
>

/** Thrown by `addToCart` when the cart's quantity of the variant plus the added one exceeds its stock; nothing is added. `availableQuantity` is the stock, at most CART_LINE_ITEM_MAX_QUANTITY. */
export class InsufficientStockError extends Error {
  constructor(readonly availableQuantity: number) {
    super(`Only ${availableQuantity} in stock`)
    this.name = 'InsufficientStockError'
  }
}

/**
 * The lines that ask for more than their stock, by id, with that stock: every line of a variant whose lines together
 * ask for more than it. A line without `maxQuantity` tracks none. A stock at CART_LINE_ITEM_MAX_QUANTITY may be
 * more, so there only a line above it on its own counts.
 */
export function linesAboveStock(
  lines: readonly Pick<
    LineItemResponse,
    'id' | 'productId' | 'variantId' | 'quantity' | 'maxQuantity'
  >[]
): Map<string, number> {
  const variant = (line: (typeof lines)[number]) =>
    `${line.productId}/${line.variantId ?? ''}`
  const asked = new Map<string, number>()
  for (const line of lines) {
    if (line.maxQuantity !== undefined) {
      asked.set(variant(line), (asked.get(variant(line)) ?? 0) + line.quantity)
    }
  }
  const short = new Map<string, number>()
  for (const line of lines) {
    const stock = line.maxQuantity
    if (stock === undefined) {
      continue
    }
    const quantity =
      stock < CART_LINE_ITEM_MAX_QUANTITY
        ? (asked.get(variant(line)) ?? 0)
        : line.quantity
    if (quantity > stock) {
      short.set(line.id, stock)
    }
  }
  return short
}

/** The BFF's 400 body for a payment refused to start while lines ask for more than their stock: those lines' ids. */
export const QuantityAboveStockResponseSchema = z.object({
  reason: z.literal('quantityAboveStock'),
  details: z.object({ lineItemIds: z.array(z.string()).min(1) }),
})

export type QuantityAboveStockResponse = z.infer<
  typeof QuantityAboveStockResponseSchema
>

/** Thrown when the cart changed after the version the caller checked. */
export class CartVersionConflictError extends Error {
  constructor() {
    super('Cart was modified concurrently')
    this.name = 'CartVersionConflictError'
  }
}

/**
 * Set billing address request schema - excludes isDefaultShipping and isDefaultBilling
 * as these fields are only relevant for customer addresses, not cart billing addresses
 */
export const SetBillingAddressRequestSchema = AddressRequestSchema.omit({
  isDefaultShipping: true,
  isDefaultBilling: true,
})

export type SetBillingAddressRequest = z.infer<
  typeof SetBillingAddressRequestSchema
>

/**
 * Set shipping address request schema - excludes isDefaultShipping and isDefaultBilling
 * as these fields are only relevant for customer addresses, not cart shipping addresses
 */
export const SetShippingAddressRequestSchema = AddressRequestSchema.omit({
  isDefaultShipping: true,
  isDefaultBilling: true,
})

export type SetShippingAddressRequest = z.infer<
  typeof SetShippingAddressRequestSchema
>

/** One address of a split: where, and how many of which lines go there. */
export const SplitShippingRequestSchema = z.object({
  key: SplitShippingKeySchema,
  address: SetShippingAddressRequestSchema,
  lines: z.array(SplitShippingLineSchema).min(1),
})

export type SplitShippingRequest = z.infer<typeof SplitShippingRequestSchema>

/** The whole split at once: replaces the previous one, delivery methods included; keys and lines each once per address. */
export const SetShippingSplitRequestSchema = z.object({
  shipping: z
    .array(SplitShippingRequestSchema)
    .min(SHIPPING_SPLIT_MIN_ADDRESSES)
    .max(SHIPPING_SPLIT_MAX_ADDRESSES)
    .refine(
      (shipping) =>
        new Set(shipping.map(({ key }) => key)).size === shipping.length,
      'Each address needs its own key'
    )
    .refine(
      (shipping) =>
        shipping.every(
          ({ lines }) =>
            new Set(lines.map(({ lineItemId }) => lineItemId)).size ===
            lines.length
        ),
      'A line is named once per address'
    ),
})

export type SetShippingSplitRequest = z.infer<
  typeof SetShippingSplitRequestSchema
>

export const SetSplitShippingMethodRequestSchema = z.object({
  key: SplitShippingKeySchema,
  shippingMethodId: z.string().min(1),
})

export type SetSplitShippingMethodRequest = z.infer<
  typeof SetSplitShippingMethodRequestSchema
>

export const SHIPPING_SPLIT_ERROR_REASONS = [
  // The split names more of a line than the cart holds, or a line it does not hold
  'overAssigned',
  // Payment: a line's quantity is not fully sent to the addresses
  'unassignedQuantity',
  // Payment: an address of the split has no delivery method
  'missingShippingMethod',
  // Payment: an address of the split receives no items (its line was lowered or removed since)
  'emptyAddress',
  // The cart cannot ship to several addresses
  'notSplittable',
  // No delivery method serves one of the addresses
  'noShippingMethod',
] as const

export type ShippingSplitErrorReason =
  (typeof SHIPPING_SPLIT_ERROR_REASONS)[number]

/** Thrown by data-source implementations when the platform refuses a split. */
export class ShippingSplitError extends Error {
  constructor(readonly reason: ShippingSplitErrorReason) {
    super(`Shipping split rejected: ${reason}`)
    this.name = 'ShippingSplitError'
  }
}
