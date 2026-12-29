import { PaymentMethodNotOfferedResponseSchema } from '@core/contracts/cart/payment-method'

/** Payment refused to start: the cart's payment method is not offered for it (any more). */
export class PaymentMethodNotOfferedRefusal extends Error {
  constructor() {
    super('Payment refused: the payment method is not offered for this cart')
    this.name = 'PaymentMethodNotOfferedRefusal'
  }
}

/** Throws a PaymentMethodNotOfferedRefusal when the response is a 400 with that reason; anything else falls through. */
export async function throwPaymentMethodNotOfferedError(
  response: Response
): Promise<undefined> {
  if (response.status !== 400) {
    return undefined
  }
  const body: unknown = await response.json().catch(() => undefined)
  if (PaymentMethodNotOfferedResponseSchema.safeParse(body).success) {
    throw new PaymentMethodNotOfferedRefusal()
  }
  return undefined
}
