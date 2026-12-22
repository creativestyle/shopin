import {
  PaymentMethodResponseSchema,
  type PaymentMethodResponse,
  type PaymentMethodsResponse,
} from '@core/contracts/cart/payment-method'

const { shape } = PaymentMethodResponseSchema
// A bad optional field is left out, not the method
const OfferedMethodSchema = PaymentMethodResponseSchema.extend({
  localizedDescription: shape.localizedDescription.catch(undefined),
  logo: shape.logo.catch(undefined),
  isDefault: shape.isDefault.catch(undefined),
})

/** The integration's methods the shop can show: those with an id, a name and a supported type, in the provider's order. */
export function toPaymentMethods(answer: {
  paymentMethods?: unknown
}): PaymentMethodsResponse {
  const methods: unknown[] = Array.isArray(answer.paymentMethods)
    ? answer.paymentMethods
    : []
  return {
    paymentMethods: methods.flatMap((method): PaymentMethodResponse[] => {
      const parsed = OfferedMethodSchema.safeParse(method)
      return parsed.success ? [parsed.data] : []
    }),
  }
}
