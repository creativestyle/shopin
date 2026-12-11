import {
  isInStoreAssortment,
  type StoreProductSelection,
} from '@core/contracts/product/store-assortment'

/** The mock's store assortment (store = language): de-DE hides these, en-US sells everything; see the README. */
export const STORE_ASSORTMENT = {
  categorySlug: 'e2e-store-assortment',
  /** "Electronic Steel Bike": not in the de-DE store */
  productOutsideAssortment: 'e2e-product-outside-assortment',
  /** "Ergonomic Marble Pizza": its variant 2 is not in the de-DE store */
  productWithExcludedVariant: 'e2e-product-with-excluded-variant',
  excludedVariantId: '2',
} as const

const STORE_SELECTIONS: Record<string, StoreProductSelection[]> = {
  'de-DE': [
    {
      mode: 'IndividualExclusion',
      active: true,
      products: {
        [STORE_ASSORTMENT.productOutsideAssortment]: {},
        [STORE_ASSORTMENT.productWithExcludedVariant]: {
          variantExclusion: [STORE_ASSORTMENT.excludedVariantId],
        },
      },
    },
  ],
}

/** The language's store selections; none for a store without any. */
export function storeSelections(language: string): StoreProductSelection[] {
  return STORE_SELECTIONS[language] ?? []
}

/** The slugs the language's store selections name. */
export function selectionProductSlugs(language: string): string[] {
  return [
    ...new Set(
      storeSelections(language).flatMap((s) => Object.keys(s.products))
    ),
  ]
}

/** Whether the language's store sells the product with this slug (or that variant of it). */
export function isInMockAssortment(
  language: string,
  slug: string,
  variantId?: string
): boolean {
  return isInStoreAssortment(storeSelections(language), slug, variantId)
}
