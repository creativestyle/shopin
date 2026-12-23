import type {
  SearchSorting,
  _SearchQuery,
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
import type { PriceSelection } from '../config/stores'
import type { BestSeller } from '../sales/sales-counter'
import { withAssortment } from './assortment'
import { bestSellingPage, type IdSearch } from './best-selling-page'

export interface FacetedSearchParams {
  client: Client
  baseQuery: _SearchQuery
  countQuery: _SearchQuery
  hasActiveFilters: boolean
  postFilters: _SearchQuery[]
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
  /** Sorted best-selling: these lead the page (`bestSellingPage`), and `sortExpressions` order the rest */
  bestSellers?: readonly BestSeller[]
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

/** The page as commercetools can serve it: past the window, the last page inside it */
function withinSearchWindow(offset: number, limit: number) {
  const size = Math.min(limit, SEARCH_MAX_LIMIT)
  if (offset + size <= SEARCH_RESULT_WINDOW) {
    return { offset, limit: size }
  }
  const last = Math.floor((SEARCH_RESULT_WINDOW - 1) / size) * size
  return { offset: last, limit: SEARCH_RESULT_WINDOW - last }
}

function withValueLimit(facet: ProductSearchFacetExpression) {
  if (!('distinct' in facet)) {
    return facet
  }
  const { distinct } = facet as ProductSearchFacetDistinctExpression
  const limit = Math.min(distinct.limit ?? MAX_FACET_VALUES, MAX_FACET_VALUES)
  return { distinct: { ...distinct, limit } }
}

export async function executeFacetedSearch(
  params: FacetedSearchParams
): Promise<FacetedSearchResult> {
  const {
    client,
    baseQuery,
    countQuery,
    hasActiveFilters,
    postFilters,
    sortExpressions,
    language,
    prices,
    storeKey,
    filterableAttributes,
    assortment,
    bestSellers,
  } = params
  const { offset, limit } = params.searchWindow
    ? withinSearchWindow(params.offset, params.limit)
    : params
  const facets = params.facets.map(withValueLimit)
  const postFilter = postFilters.length > 0 && {
    postFilter:
      postFilters.length === 1 ? postFilters[0] : { and: postFilters },
  }

  // Best-selling: this search gives the facets and the total, bestSellingPage the page
  const mainSearchPromise = client
    .products()
    .search()
    .post({
      body: {
        query: withAssortment(baseQuery, assortment),
        ...postFilter,
        facets,
        sort: sortExpressions,
        limit: bestSellers ? 0 : limit,
        offset: bestSellers ? 0 : offset,
      },
    })
    .execute()

  const idSearch: IdSearch = async (query, from, size) => {
    const { body } = await client
      .products()
      .search()
      .post({
        body: {
          query: withAssortment(query, assortment),
          ...postFilter,
          sort: sortExpressions,
          limit: size,
          offset: from,
        },
      })
      .execute()
    return { ids: (body.results ?? []).map((r) => r.id), total: body.total }
  }
  const pagePromise = bestSellers
    ? bestSellingPage(idSearch, baseQuery, bestSellers, offset, limit)
    : Promise.resolve(undefined)

  const countsPromise = hasActiveFilters
    ? client
        .products()
        .search()
        .post({
          body: {
            query: withAssortment(countQuery, assortment),
            facets,
            limit: 0,
          },
        })
        .execute()
    : Promise.resolve(null)

  const [searchResponse, countsResponse, bestSellingIds] = await Promise.all([
    mainSearchPromise,
    countsPromise,
    pagePromise,
  ])

  const facetResults = mergeFacetCounts(
    searchResponse.body.facets,
    countsResponse?.body.facets
  )

  const results = searchResponse.body.results || []
  const total = searchResponse.body.total ?? 0
  const ids = bestSellingIds ?? results.map((r) => r.id)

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
