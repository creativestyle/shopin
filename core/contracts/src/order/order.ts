import { z } from 'zod'
import { MAX_ORDERS_OFFSET, MAX_ORDERS_PER_REQUEST } from '@config/constants'
import { BasicPriceResponseSchema } from '../core/basic-price'
import {
  LineItemResponseSchema,
  ShippingInfoResponseSchema,
  PaymentInfoResponseSchema,
  DiscountCodeResponseSchema,
  AppliedDiscountResponseSchema,
  CartResponseSchema,
  SplitShippingKeySchema,
  SplitShippingResponseSchema,
} from '../cart/cart'
import { AddressBaseSchema } from '../address/address-base'
import { ReturnItemResponseSchema, ReturnOptionsResponseSchema } from './return'

export const DEFAULT_ORDER_PAGE_SIZE = 20
export const ORDER_NUMBER_FILTER_MAX_LENGTH = 100

export const OrderStateSchema = z.enum([
  'Open',
  'Confirmed',
  'Processing',
  'Shipped',
  'Complete',
  'Delivered',
  'Cancelled',
])

export type OrderState = z.infer<typeof OrderStateSchema>

/** A parcel of a delivery; tracking data only once the carrier has given it. */
export const ParcelResponseSchema = z.object({
  id: z.string(),
  trackingNumber: z.string().optional(),
  carrier: z.string().optional(),
  // Only for a carrier the integration has a tracking page for; never a script link
  trackingUrl: z.url({ protocol: /^https?$/ }).optional(),
})

export type ParcelResponse = z.infer<typeof ParcelResponseSchema>

/** An order line, or part of it, sent in a delivery: `lineItemId` names one of the order's `lineItems`. */
export const DeliveryItemResponseSchema = z.object({
  lineItemId: z.string(),
  quantity: z.number().int().positive(),
})

export type DeliveryItemResponse = z.infer<typeof DeliveryItemResponseSchema>

/** One shipment of an order, with its items and the parcels they travel in. */
export const DeliveryResponseSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  // On an order shipped to several addresses: the `shippingSplit` key of the address it goes to
  shippingKey: SplitShippingKeySchema.optional(),
  items: z.array(DeliveryItemResponseSchema),
  parcels: z.array(ParcelResponseSchema),
})

export type DeliveryResponse = z.infer<typeof DeliveryResponseSchema>

/**
 * Order response schema - includes full order details
 */
export const OrderResponseSchema = z.object({
  id: z.string(),
  version: z.number().optional(),
  orderNumber: z.string(),
  createdAt: z.string(),
  orderState: OrderStateSchema,
  // The platform's own states behind orderState, e.g. { shipmentState: 'Delayed' }
  providerStatus: z.record(z.string(), z.string()).optional(),
  lineItems: z.array(LineItemResponseSchema),
  subtotal: BasicPriceResponseSchema,
  tax: BasicPriceResponseSchema.optional(),
  // Every discount: on the items, on shipping and on the cart total
  discountAmount: BasicPriceResponseSchema.optional(),
  // The part of discountAmount taken off the cart total, items and shipping together
  discountOnTotal: BasicPriceResponseSchema.optional(),
  discounts: z.array(AppliedDiscountResponseSchema).optional(),
  discountCodes: z.array(DiscountCodeResponseSchema).optional(),
  grandTotal: BasicPriceResponseSchema,
  currency: z.string(),
  itemCount: z.number().int().nonnegative(),
  email: z.string().optional(),
  billingAddress: AddressBaseSchema.optional(),
  shippingAddress: AddressBaseSchema.optional(),
  shippingInfo: ShippingInfoResponseSchema,
  // Set when the order ships to several addresses: which quantity of which line goes where
  shippingSplit: z.array(SplitShippingResponseSchema).optional(),
  paymentInfo: PaymentInfoResponseSchema,
  // Empty until the first delivery is created
  deliveries: z.array(DeliveryResponseSchema),
  // Empty until the customer returns something
  returnItems: z.array(ReturnItemResponseSchema),
  // Set by the BFF on a delivered order while returns are on; never by an integration
  returnOptions: ReturnOptionsResponseSchema.optional(),
})

export type OrderResponse = z.infer<typeof OrderResponseSchema>

/**
 * Order summary schema - lightweight version for list view
 */
export const OrderSummaryResponseSchema = z.object({
  id: z.string(),
  orderNumber: z.string(),
  createdAt: z.string(),
  orderState: OrderStateSchema,
  grandTotal: BasicPriceResponseSchema,
  currency: z.string(),
  itemCount: z.number().int().nonnegative(),
  deliveryTime: z.string().optional(),
  lineItemImages: z.array(
    z.object({
      url: z.string(),
      alt: z.string().optional(),
    })
  ),
})

export type OrderSummaryResponse = z.infer<typeof OrderSummaryResponseSchema>

/**
 * Get orders request schema - pagination and filters
 */
export const GetOrdersRequestSchema = z.object({
  limit: z.number().int().positive().max(MAX_ORDERS_PER_REQUEST).optional(),
  offset: z.number().int().nonnegative().max(MAX_ORDERS_OFFSET).optional(),
  // Exact match on the number the list shows; no control characters, which a backend's query text may not take
  orderNumber: z
    .string()
    .trim()
    .min(1)
    .max(ORDER_NUMBER_FILTER_MAX_LENGTH)
    .regex(/^[^\p{Cc}\p{Cs}]+$/u)
    .optional(),
  status: OrderStateSchema.optional(),
  // Only orders with at least one returned item
  withReturns: z.boolean().optional(),
})

export type GetOrdersRequest = z.infer<typeof GetOrdersRequestSchema>

/**
 * Orders list response schema - includes pagination info
 */
export const OrdersResponseSchema = z.object({
  orders: z.array(OrderSummaryResponseSchema),
  total: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
})

export type OrdersResponse = z.infer<typeof OrdersResponseSchema>

// quantity-limit: its cart line takes no more, or only part; not-added: the cart failed after other lines were added
export const REORDER_LEFT_OUT_REASONS = [
  'not-sold',
  'out-of-stock',
  'quantity-limit',
  'not-added',
] as const

/** An order line not put back into the cart, or added only in part, by the name the shopper saw on the order. */
export const ReorderLeftOutLineSchema = z.object({
  name: z.string(),
  reason: z.enum(REORDER_LEFT_OUT_REASONS),
})

export type ReorderLeftOutLine = z.infer<typeof ReorderLeftOutLineSchema>

/** The active cart after an order's still-sold lines were added, and the lines left out. */
export const ReorderResponseSchema = z.object({
  cart: CartResponseSchema,
  leftOut: z.array(ReorderLeftOutLineSchema),
  // Order lines actually put into the cart
  addedCount: z.number().int().nonnegative(),
})

export type ReorderResponse = z.infer<typeof ReorderResponseSchema>
