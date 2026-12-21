import {
  InsufficientStockError,
  InsufficientStockResponseSchema,
} from '@core/contracts/cart/cart'

/** The refusal for stock in a 400 body, else undefined (the caller's default handling). */
export async function toInsufficientStockError(
  response: Response
): Promise<InsufficientStockError | undefined> {
  if (response.status !== 400) {
    return undefined
  }
  try {
    const parsed = InsufficientStockResponseSchema.safeParse(
      await response.clone().json()
    )
    return parsed.success
      ? new InsufficientStockError(parsed.data.details.availableQuantity)
      : undefined
  } catch {
    return undefined
  }
}
