import {
  FiltersSchema,
  PageSchema,
  SaleOnlySchema,
  PriceMinSchema,
  PriceMaxSchema,
  sortSchema,
} from '@core/contracts/product-collection/product-collection-page'
import { MIN_PAGE, defaultSort, type SortOption } from '@config/constants'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'

export type PlpSearchParams = {
  page: number
  sort: SortOption
  filters: Filters | undefined
  saleOnly: boolean
  priceMin: number | undefined
  priceMax: number | undefined
}

export function parsePlpSearchParams(
  search: Record<string, string | string[] | undefined>
): PlpSearchParams {
  // A page the BFF would refuse is page 1
  const page = PageSchema.catch(MIN_PAGE).parse(search.page)

  const sort = sortSchema('category').parse(search.sort)

  const filtersResult = FiltersSchema.safeParse(search.filters)
  const filters = filtersResult.success ? filtersResult.data : undefined

  const saleOnlyResult = SaleOnlySchema.safeParse(search.saleOnly)
  const saleOnly = saleOnlyResult.success ? saleOnlyResult.data : false

  const priceMinResult = PriceMinSchema.safeParse(search.priceMin)
  const priceMin = priceMinResult.success ? priceMinResult.data : undefined

  const priceMaxResult = PriceMaxSchema.safeParse(search.priceMax)
  const priceMax = priceMaxResult.success ? priceMaxResult.data : undefined

  return { page, sort, filters, saleOnly, priceMin, priceMax }
}

/**
 * True when the URL refines the collection (filters, non-default sort, price range
 * or sale-only). Such URLs show a subset of the same products under a different
 * address, so they are excluded from the index — see
 * buildProductCollectionPageMetadata. Pagination is not a refinement.
 */
export function hasActiveRefinements({
  sort,
  filters,
  saleOnly,
  priceMin,
  priceMax,
}: PlpSearchParams): boolean {
  return (
    sort !== defaultSort('category') ||
    saleOnly ||
    priceMin !== undefined ||
    priceMax !== undefined ||
    Object.values(filters ?? {}).some((values) => values.length > 0)
  )
}
