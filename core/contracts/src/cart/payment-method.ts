import { z } from 'zod'

/**
 * Payment method response schema
 * Compatible with commercetools PaymentMethod structure
 */
export const PaymentMethodResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  localizedDescription: z.record(z.string(), z.string()).optional(),
  method: z.string().optional(), // e.g., 'credit-card', 'paypal', 'invoice', etc.
  paymentInterface: z.string().optional(), // e.g., 'stripe', 'paypal', 'adyen', etc.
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

/**
 * Set payment method request schema
 */
export const SetPaymentMethodRequestSchema = z.object({
  paymentMethodId: z.string(),
  paymentInterface: z.string().min(1),
  paymentMethodName: z.string().min(1),
  localizedDescription: z.record(z.string(), z.string()).optional(),
})

export type SetPaymentMethodRequest = z.infer<
  typeof SetPaymentMethodRequestSchema
>

/**
 * Initiate payment request schema
 */
export const InitiatePaymentRequestSchema = z.object({
  cartId: z.string(),
})

export type InitiatePaymentRequest = z.infer<
  typeof InitiatePaymentRequestSchema
>

/** Payment interface of the demo payment provider. */
export const DEMO_PAYMENT_INTERFACE = 'mocked'

/**
 * Authorize demo payment request schema
 */
export const AuthorizeDemoPaymentRequestSchema = z.object({
  cartId: z.string(),
})

export type AuthorizeDemoPaymentRequest = z.infer<
  typeof AuthorizeDemoPaymentRequestSchema
>

/** What the storefront hands the configured psp's payment page. */
export interface PaymentPageProps {
  /** Authorizes the payment; resolves false when it was not authorized. */
  onPayNow: (paymentId: string) => Promise<boolean>
}
