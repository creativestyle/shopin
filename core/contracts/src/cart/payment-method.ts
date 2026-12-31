import { z } from 'zod'
import {
  BasicPriceResponseSchema,
  type BasicPriceResponse,
} from '../core/basic-price'
import { OrderOutOfStockResponseSchema } from '../order/order-out-of-stock'

/** The kinds of payment method the shop shows; a provider's method of any other kind is left out. */
export const PAYMENT_METHOD_TYPES = [
  'card',
  'wallet',
  'bank-transfer',
  'online-banking',
  'direct-debit',
  'invoice',
  'pay-later',
] as const

export const PaymentMethodTypeSchema = z.enum(PAYMENT_METHOD_TYPES)

export type PaymentMethodType = z.infer<typeof PaymentMethodTypeSchema>

/** Payment method response schema */
export const PaymentMethodResponseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  localizedDescription: z.record(z.string(), z.string()).optional(),
  method: PaymentMethodTypeSchema,
  // The method's logo: an image URL, or a data: URL
  logo: z.string().min(1).optional(),
  provider: z.string().min(1), // who processes it, e.g. 'mocked'
  isDefault: z.boolean().optional(),
})

export type PaymentMethodResponse = z.infer<typeof PaymentMethodResponseSchema>

/**
 * Payment methods response schema
 */
export const PaymentMethodsResponseSchema = z.object({
  paymentMethods: z.array(PaymentMethodResponseSchema),
})

export type PaymentMethodsResponse = z.infer<
  typeof PaymentMethodsResponseSchema
>

/** What the payment integration offers methods for: the cart's billing country (once known) and total, with its currency. */
export interface PaymentMethodsQuery {
  country?: string
  amount: BasicPriceResponse
}

/** The BFF's 400 body for a payment refused to start: the cart's payment method is not offered for it (any more). */
export const PaymentMethodNotOfferedResponseSchema = z.object({
  reason: z.literal('paymentMethodNotOffered'),
})

/**
 * Set payment method request schema
 */
export const SetPaymentMethodRequestSchema = z.object({
  paymentMethodId: z.string(),
  provider: z.string().min(1),
  paymentMethodName: z.string().min(1),
  localizedDescription: z.record(z.string(), z.string()).optional(),
})

export type SetPaymentMethodRequest = z.infer<
  typeof SetPaymentMethodRequestSchema
>

/** What the payment integration says about a payment: whose cart, how much, and its state. */
export const PaymentResultSchema = z.object({
  cartId: z.string(),
  amount: BasicPriceResponseSchema,
  // open: nothing done with it yet (the shopper left the provider's page without paying)
  status: z.enum([
    'paid',
    'authorized',
    'pending',
    'open',
    'failed',
    'cancelled',
  ]),
})

export type PaymentResult = z.infer<typeof PaymentResultSchema>

/** The provider's return to the shop: the payment id (if the provider sends it back) and the rest of its query. */
export const PaymentReturnRequestSchema = z.object({
  paymentId: z.string().min(1).max(200).optional(),
  params: z.record(z.string(), z.string()).optional(),
})

export type PaymentReturnRequest = z.infer<typeof PaymentReturnRequestSchema>

/** The provider's notification: only the payment id; the state is always asked of the payment integration. */
export const PaymentNotifyRequestSchema = z.object({
  paymentId: z.string().min(1).max(200),
})

export type PaymentNotifyRequest = z.infer<typeof PaymentNotifyRequestSchema>

/** The BFF's 400 body for a payment refused to start while the cart lacks what an order needs: what is missing. */
export const CheckoutIncompleteResponseSchema = z.object({
  reason: z.literal('checkoutIncomplete'),
  details: z.object({
    missing: z
      .array(z.enum(['shippingAddress', 'shippingMethod', 'paymentMethod']))
      .min(1),
  }),
})

export type CheckoutIncompleteResponse = z.infer<
  typeof CheckoutIncompleteResponseSchema
>

/**
 * The refusals the commerce integration keeps with the payment's refund-due mark (`markRefundDue`), as nothing else
 * tells them once the payment is marked. A changed cart and short stock are found again.
 */
export const KeptRefusalReasonSchema = z.enum([
  'missingPrice',
  'missingTaxRate',
])

export type KeptRefusalReason = z.infer<typeof KeptRefusalReasonSchema>

/**
 * Why a paid cart was not ordered. The response of the 4xx `PaidOrderService.createOrder` throws may be one of these;
 * a refusal without one is shown with no reason.
 */
export const OrderRefusalSchema = z.union([
  OrderOutOfStockResponseSchema,
  z.object({
    reason: z.enum([
      ...KeptRefusalReasonSchema.options,
      'cartChanged',
      'alreadyOrdered',
    ]),
  }),
])

export type OrderRefusal = z.infer<typeof OrderRefusalSchema>

/**
 * `unordered`: paid, but the cart could not be ordered (`refusal`, if known); the payment is refunded.
 * `unknown`: not a payment this browser started for its cart, so nothing is asked or told about it.
 */
export const PaymentReturnResponseSchema = z.object({
  status: z.enum(['paid', 'pending', 'failed', 'unordered', 'unknown']),
  orderId: z.string().optional(),
  refusal: OrderRefusalSchema.optional(),
})

export type PaymentReturnResponse = z.infer<typeof PaymentReturnResponseSchema>

/** The demo payment provider (`provider` of its payment methods). */
export const DEMO_PAYMENT_PROVIDER = 'mocked'

/** What the storefront's route hands the configured psp's payment page (`./page`, export `PaymentPage`). */
export interface PaymentPageProps {
  paymentId: string
  locale: string
}
