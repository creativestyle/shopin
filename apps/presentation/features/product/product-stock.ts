import type { ProductDetailsResponse } from '@core/contracts/product/product-details'

/** The buy box's stock message: Add to cart names it as the reason it is unavailable. */
export const PRODUCT_STOCK_STATUS_ID = 'product-stock-status'

export type ProductStock = 'inStock' | 'variantOutOfStock' | 'outOfStock'

type Variant = NonNullable<ProductDetailsResponse['variants']>[number]

/** Sold out: a tracked stock of 0. A variant without `availableQuantity` tracks none and can always be bought. */
export const isSoldOut = (variant: Variant | undefined) =>
  variant?.availableQuantity === 0

/** Whether the variant (null: none picked yet) can be bought: outOfStock when no variant of the product can. */
export function getProductStock(
  product: Pick<ProductDetailsResponse, 'variantId' | 'variants'>,
  variantId: string | null = product.variantId
): ProductStock {
  const variants = product.variants ?? []
  if (variants.length > 0 && variants.every(isSoldOut)) {
    return 'outOfStock'
  }
  return isSoldOut(variants.find(({ id }) => id === variantId))
    ? 'variantOutOfStock'
    : 'inStock'
}
