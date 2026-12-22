import { QuantityAboveStockResponseSchema } from '@core/contracts/cart/cart'

/** Payment refused to start while lines ask for more than their stock: those lines' ids. */
export class QuantityAboveStockRefusal extends Error {
  constructor(readonly lineItemIds: readonly string[]) {
    super(`Payment refused: lines above their stock: ${lineItemIds.join(', ')}`)
    this.name = 'QuantityAboveStockRefusal'
  }
}

/** Throws a QuantityAboveStockRefusal when the response is a 400 with that reason; anything else falls through. */
export async function throwQuantityAboveStockError(
  response: Response
): Promise<undefined> {
  if (response.status !== 400) {
    return undefined
  }
  const body: unknown = await response.json().catch(() => undefined)
  const parsed = QuantityAboveStockResponseSchema.safeParse(body)
  if (parsed.success) {
    throw new QuantityAboveStockRefusal(parsed.data.details.lineItemIds)
  }
  return undefined
}
