import type {
  ProductSearchFacetResult,
  ProductSearchFacetResultStats,
} from '@commercetools/platform-sdk'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'

/** The range of the price stats facet; none when no price is in scope */
export function extractPriceRange(
  facetResults: ProductSearchFacetResult[] | undefined
): PriceRange | undefined {
  const stats = facetResults?.find((f) => f.name === 'price-facet') as
    | Partial<ProductSearchFacetResultStats>
    | undefined
  const min = Number(stats?.min)
  const max = Number(stats?.max)
  if (!stats?.count || !Number.isFinite(min) || !Number.isFinite(max)) {
    return undefined
  }
  return { minPriceInCents: Math.floor(min), maxPriceInCents: Math.ceil(max) }
}
