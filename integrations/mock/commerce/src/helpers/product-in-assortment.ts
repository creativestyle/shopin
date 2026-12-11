import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { createShopinProductCardForSlug } from '../generators/shopin-product-cards'
import {
  isInMockAssortment,
  selectionProductSlugs,
} from '../generators/shopin-store-assortment'

/** Whether the language's store sells a product, by its id, and the variant if one is given. */
export function isProductIdInMockAssortment(
  getFaker: () => Faker,
  language: string,
  productId: string,
  variantId?: string
): boolean {
  const slugs = selectionProductSlugs(language)
  if (slugs.length === 0) {
    return true
  }
  // Selections name products by slug; carts and orders know only the product id
  const slug = slugs.find(
    (s) => createShopinProductCardForSlug(getFaker(), s).id === productId
  )
  return isInMockAssortment(language, slug ?? productId, variantId)
}
