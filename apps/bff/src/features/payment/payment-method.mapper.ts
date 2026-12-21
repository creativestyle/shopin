import {
  PaymentMethodResponseSchema,
  type PaymentMethodResponse,
  type PaymentMethodsResponse,
} from '@core/contracts/cart/payment-method'

/** The integration's methods the shop can show: those with an id, a name and a supported type, in the provider's order. */
export function toPaymentMethods(answer: {
  paymentMethods?: unknown
}): PaymentMethodsResponse {
  const methods: unknown[] = Array.isArray(answer.paymentMethods)
    ? answer.paymentMethods
    : []
  return {
    paymentMethods: methods.flatMap((method): PaymentMethodResponse[] => {
      const parsed = PaymentMethodResponseSchema.safeParse(method)
      return parsed.success ? [parsed.data] : []
    }),
  }
}
