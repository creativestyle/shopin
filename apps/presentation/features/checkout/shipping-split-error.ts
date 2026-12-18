import {
  SHIPPING_SPLIT_ERROR_REASONS,
  type ShippingSplitErrorReason,
} from '@core/contracts/cart/cart'

/** A split refused, or payment refused for an incomplete split, with the BFF's reason. */
export class ShippingSplitRefusal extends Error {
  constructor(readonly reason: ShippingSplitErrorReason) {
    super(`Shipping split refused: ${reason}`)
    this.name = 'ShippingSplitRefusal'
  }
}

/** Throws a ShippingSplitRefusal when the response is a 400 with a split's reason; anything else falls through. */
export async function throwShippingSplitError(
  response: Response
): Promise<undefined> {
  if (response.status !== 400) {
    return undefined
  }
  const body: unknown = await response.json().catch(() => undefined)
  const reason = (body as { reason?: unknown } | undefined)?.reason
  const known = SHIPPING_SPLIT_ERROR_REASONS.find((r) => r === reason)
  if (known) {
    throw new ShippingSplitRefusal(known)
  }
  return undefined
}
