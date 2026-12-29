import {
  FiltersSchema,
  SaleOnlySchema,
  PriceMinSchema,
  PriceMaxSchema,
  orderPriceBounds,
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
  const parsedPage =
    typeof search.page === 'string' ? parseInt(search.page, 10) : NaN
  const page =
    !isNaN(parsedPage) && parsedPage >= MIN_PAGE ? parsedPage : MIN_PAGE

  const sort = sortSchema('category').parse(search.sort)

  const filtersResult = FiltersSchema.safeParse(search.filters)
  const filters = filtersResult.success ? filtersResult.data : undefined

  const saleOnly = SaleOnlySchema.parse(search.saleOnly)

  const priceMinResult = PriceMinSchema.safeParse(search.priceMin)
  const priceMin = priceMinResult.success ? priceMinResult.data : undefined

  const priceMaxResult = PriceMaxSchema.safeParse(search.priceMax)
  const priceMax = priceMaxResult.success ? priceMaxResult.data : undefined

  // A minimum above the maximum asks for the prices between them
  return orderPriceBounds({ page, sort, filters, saleOnly, priceMin, priceMax })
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
