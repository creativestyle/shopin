/**
 * Product query keys. Single source of truth for product-related queryKey in React Query.
 */

export const productKeys = {
  all: ['product'] as const,
  stock: (productId: string, variantIds: string[], locale: string) =>
    [...productKeys.all, productId, 'stock', variantIds, locale] as const,
}
