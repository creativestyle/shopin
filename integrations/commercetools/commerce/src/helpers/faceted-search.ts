import type {
  SearchSorting,
  _SearchQuery,
  ProductSearchRequest,
  ProductSearchFacetExpression,
  ProductSearchFacetDistinctExpression,
} from '@commercetools/platform-sdk'
import type { Client } from '@integrations/commercetools-core'
import type { Facet } from '@core/contracts/product-collection/facet'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import {
  mapFacetsFromResponse,
  extractPriceRange,
  centAmountDigits,
  mergeFacetCounts,
  type FilterableAttribute,
} from '../mappers/product-collection'
import { mapProjectionsToCards } from '../mappers/search-results'
import { fetchProjectionsByIds } from './fetch-projections'
import type { AttributeFilter } from './product-collection-filters'
import type { PriceSelection } from '../config/stores'
import { withAssortment } from './assortment'

export interface FacetedSearchParams {
  client: Client
  baseQuery: _SearchQuery
  /** The filters of no facet: they narrow every facet's counts */
  postFilters: _SearchQuery[]
  /** Each narrows the products and every other facet's counts, not its own */
  attributeFilters: AttributeFilter[]
  facets: ProductSearchFacetExpression[]
  sortExpressions: SearchSorting[]
  language: string
  prices: PriceSelection
  /** The commercetools Store whose product tailoring the cards show */
  storeKey: string
  limit: number
  offset: number
  /** Send a page past result 10,000 as the last page inside it; search results only, category listings page as asked */
  searchWindow?: boolean
  filterableAttributes: FilterableAttribute[]
  /** The store's assortment criterion, when it has one */
  assortment?: _SearchQuery
}

export interface FacetedSearchResult {
  products: ProductCardResponse[]
  facets: Facet[]
  priceRange: PriceRange | undefined
  total: number
}

/** Product Search returns only the first 10,000 results, at most 100 a page (docs.commercetools.com/api/search-query-language) */
export const SEARCH_RESULT_WINDOW = 10_000
const SEARCH_MAX_LIMIT = 100
/** The documented maximum of terms per facet (docs.commercetools.com/api/limits) */
const MAX_FACET_VALUES = 200
/** Our own cap: selected facets past it are counted under their own selection too, so their other values can show 0 */
const MAX_OWN_COUNT_SEARCHES = 10

/** The page as commercetools can serve it: past the window, the last page inside it */
function withinSearchWindow(offset: number, limit: number) {
  const size = Math.min(limit, SEARCH_MAX_LIMIT)
  if (offset + size <= SEARCH_RESULT_WINDOW) {
    return { offset, limit: size }
  }
  const last = Math.floor((SEARCH_RESULT_WINDOW - 1) / size) * size
  return { offset: last, limit: SEARCH_RESULT_WINDOW - last }
}

const isDistinct = (
  facet: ProductSearchFacetExpression
): facet is ProductSearchFacetDistinctExpression => 'distinct' in facet

function withValueLimit(facet: ProductSearchFacetExpression) {
  if (!isDistinct(facet)) {
    return facet
  }
  const { distinct } = facet
  const limit = Math.min(distinct.limit ?? MAX_FACET_VALUES, MAX_FACET_VALUES)
  return { distinct: { ...distinct, limit } }
}

const allOf = (filters: _SearchQuery[]): _SearchQuery =>
  filters.length === 1 ? filters[0] : { and: filters }

/**
 * The searches that count the facets under the active filters: one for the facets with nothing selected, one per
 * selected facet without its own filter. None where no other filter is left: the main search has those counts.
 */
function countSearches(
  params: FacetedSearchParams,
  facets: ProductSearchFacetExpression[]
): ProductSearchRequest[] {
  const { baseQuery, postFilters, attributeFilters, assortment } = params
  const counting = attributeFilters.slice(0, MAX_OWN_COUNT_SEARCHES)
  const selected = counting.map(({ facet }) => facet)
  return [undefined, ...selected].flatMap((own) => {
    const others = attributeFilters.filter(({ facet }) => facet !== own)
    const filters = [...postFilters, ...others.map(({ filter }) => filter)]
    const counted = facets
      .filter(isDistinct)
      .filter(({ distinct: { name } }) =>
        own ? name === own : !selected.includes(name)
      )
    const query = withAssortment({ and: [baseQuery, ...filters] }, assortment)
    return filters.length > 0 && counted.length > 0
      ? [{ query, facets: counted, limit: 0 }]
      : []
  })
}

export async function executeFacetedSearch(
  params: FacetedSearchParams
): Promise<FacetedSearchResult> {
  const {
    client,
    baseQuery,
    postFilters,
    attributeFilters,
    sortExpressions,
    language,
    prices,
    storeKey,
    filterableAttributes,
    assortment,
  } = params
  const { offset, limit } = params.searchWindow
    ? withinSearchWindow(params.offset, params.limit)
    : params
  const facets = params.facets.map(withValueLimit)

  const activeFilters = [
    ...attributeFilters.map(({ filter }) => filter),
    ...postFilters,
  ]
  const search = (body: ProductSearchRequest) =>
    client.products().search().post({ body }).execute()

  const [searchResponse, ...countResponses] = await Promise.all([
    search({
      query: withAssortment(baseQuery, assortment),
      ...(activeFilters.length > 0 && { postFilter: allOf(activeFilters) }),
      facets,
      sort: sortExpressions,
      limit,
      offset,
    }),
    ...countSearches(params, facets).map(search),
  ])

  const facetResults = mergeFacetCounts(
    searchResponse.body.facets,
    countResponses.flatMap(({ body }) => body.facets ?? [])
  )

  const results = searchResponse.body.results || []
  const total = searchResponse.body.total ?? 0
  const ids = results.map((r) => r.id)

  const projections = ids.length
    ? await fetchProjectionsByIds(client, ids, language, prices, storeKey)
    : []

  return {
    products: mapProjectionsToCards(ids, projections, language),
    facets: mapFacetsFromResponse(facetResults, filterableAttributes, language),
    priceRange: extractPriceRange(facetResults, {
      currency: prices.priceCurrency,
      fractionDigits: centAmountDigits(projections, prices.priceCurrency),
    }),
    total,
  }
}
