import type { LineItemResponse } from '@core/contracts/cart/cart'

/** The line total the platform charges, and the full one it is reduced from, if any. */
export function calculateItemPrices({ total }: LineItemResponse) {
  // A discount to 0 (free) is still a discount: compare with undefined, not truthiness.
  return total.discountedPriceInCents === undefined
    ? { totalPrice: total.regularPriceInCents, originalPrice: undefined }
    : {
        totalPrice: total.discountedPriceInCents,
        originalPrice: total.regularPriceInCents,
      }
}

/**
 * Get the per-unit price (discounted if present, otherwise regular).
 */
export function getUnitPrice(item: LineItemResponse): number {
  return item.price.discountedPriceInCents ?? item.price.regularPriceInCents
}
