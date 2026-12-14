import type { LineItemResponse } from '@core/contracts/cart/cart'

/**
 * Calculate item prices (total and original if discounted).
 * Returns both the total price (discounted or regular) and the original total price
 * if the item is discounted (for discount display).
 */
export function calculateItemPrices(item: LineItemResponse): {
  totalPrice: number
  originalPrice: number | undefined
} {
  const totalPrice =
    (item.price.discountedPriceInCents ?? item.price.regularPriceInCents) *
    item.quantity

  // A discount to 0 (free) is still a discount: compare with undefined, not truthiness.
  const originalPrice =
    item.price.discountedPriceInCents !== undefined
      ? item.price.regularPriceInCents * item.quantity
      : undefined

  return { totalPrice, originalPrice }
}

/**
 * Get the per-unit price (discounted if present, otherwise regular).
 */
export function getUnitPrice(item: LineItemResponse): number {
  return item.price.discountedPriceInCents ?? item.price.regularPriceInCents
}
