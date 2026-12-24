import {
  FiltersSchema,
  PageSchema,
  SaleOnlySchema,
  PriceMinSchema,
  PriceMaxSchema,
  sortSchema,
} from '@core/contracts/product-collection/product-collection-page'
import {
  MIN_PAGE,
  SEARCH_PARAM_FILTERS,
  SEARCH_PARAM_PAGE,
  SEARCH_PARAM_PRICE_MAX,
  SEARCH_PARAM_PRICE_MIN,
  SEARCH_PARAM_SALE_ONLY,
  SEARCH_PARAM_SORT,
  defaultSort,
  type Listing,
  type SortOption,
} from '@config/constants'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'

/** A URL's query as Next.js hands it to a page: a repeated parameter is a list. */
export type RawSearchParams = Record<string, string | string[] | undefined>

export type PlpSearchParams = {
  page: number
  sort: SortOption
  filters: Filters | undefined
  saleOnly: boolean
  priceMin: number | undefined
  priceMax: number | undefined
}

/** A parameter's value when it is given once and not blank; a repeated or blank one counts as absent. */
function singleValue(raw: string | string[] | undefined): string | undefined {
  const [value, ...rest] = typeof raw === 'string' ? [raw] : (raw ?? [])
  return rest.length === 0 && value?.trim() ? value : undefined
}

/** The listing's filters from the `filters` parameter; repeated, empty or malformed ones are no filters; a value given twice counts once. */
export function parseFilters(raw: string | string[] | undefined): Filters {
  const result = FiltersSchema.safeParse(singleValue(raw))
  if (!result.success || !result.data) {
    return undefined
  }
  return Object.fromEntries(
    Object.entries(result.data).map(([facet, values]) => [
      facet,
      [...new Set(values)],
    ])
  )
}

/** The query in the shape Next.js hands a page, read from the browser's search params. */
export function searchParamsToRecord(
  params: Pick<URLSearchParams, 'keys' | 'getAll'> | null
): RawSearchParams {
  if (!params) {
    return {}
  }
  return Object.fromEntries(
    [...new Set(params.keys())].map((key) => {
      const values = params.getAll(key)
      return [key, values.length === 1 ? values[0] : values]
    })
  )
}

/** Reads a listing's query; a repeated, empty or invalid parameter falls back to its default. */
export function parsePlpSearchParams(
  search: RawSearchParams,
  listing: Listing = 'category'
): PlpSearchParams {
  const value = (name: string) => singleValue(search[name])

  return {
    page: PageSchema.catch(MIN_PAGE).parse(value(SEARCH_PARAM_PAGE)),
    sort: sortSchema(listing).parse(value(SEARCH_PARAM_SORT)),
    filters: parseFilters(search[SEARCH_PARAM_FILTERS]),
    saleOnly: SaleOnlySchema.catch(false).parse(value(SEARCH_PARAM_SALE_ONLY)),
    priceMin: PriceMinSchema.catch(undefined).parse(
      value(SEARCH_PARAM_PRICE_MIN)
    ),
    priceMax: PriceMaxSchema.catch(undefined).parse(
      value(SEARCH_PARAM_PRICE_MAX)
    ),
  }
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
