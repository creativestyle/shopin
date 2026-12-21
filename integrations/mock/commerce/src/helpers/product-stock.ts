import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { createShopinProductCardForSlug } from '../generators/shopin-product-cards'
import { getShopinProductVariantSummary } from '../generators/shopin-product-details'
import { getSlugStock, STOCK_PRODUCTS } from '../generators/shopin-sale-status'

/** The slug of a stock fixture, by its product id; carts know only the id. */
export function stockProductSlug(
  getFaker: () => Faker,
  productId: string
): string | undefined {
  return Object.values(STOCK_PRODUCTS).find(
    (slug) => createShopinProductCardForSlug(getFaker(), slug).id === productId
  )
}

/** A stock fixture's variant: its id (none asked: the default one), the default one's, and its stock. */
export type MockVariantStock = {
  variantId: string
  defaultVariantId: string
  availableQuantity: number
}

/**
 * A stock fixture's variant stock by product id (no variant: the default one); undefined for any other product,
 * the reorder fixtures (SHOPIN_STOCK) included: they stand for stock that ran out after the order.
 */
export function getMockStock(
  getFaker: () => Faker,
  productId: string,
  variantId?: string
): MockVariantStock | undefined {
  const slug = stockProductSlug(getFaker, productId)
  if (!slug) {
    return undefined
  }
  const defaultVariantId = getShopinProductVariantSummary(
    getFaker(),
    slug
  ).variantId
  const resolved = variantId ?? defaultVariantId
  const availableQuantity = getSlugStock(slug, resolved, defaultVariantId)
  return availableQuantity === undefined
    ? undefined
    : { variantId: resolved, defaultVariantId, availableQuantity }
}
