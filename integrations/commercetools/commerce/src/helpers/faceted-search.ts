import type {
  SearchSorting,
  _SearchQuery,
  ProductSearchFacetExpression,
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
import { withAssortment } from './assortment'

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

export async function executeFacetedSearch(
  params: FacetedSearchParams
): Promise<FacetedSearchResult> {
  const {
    client,
    baseQuery,
    countQuery,
    hasActiveFilters,
    postFilters,
    facets,
    sortExpressions,
    language,
    prices,
    storeKey,
    limit,
    offset,
    filterableAttributes,
    assortment,
  } = params

  const mainSearchPromise = client
    .products()
    .search()
    .post({
      body: {
        query: withAssortment(baseQuery, assortment),
        ...(postFilters.length > 0 && {
          postFilter:
            postFilters.length === 1 ? postFilters[0] : { and: postFilters },
        }),
        facets,
        sort: sortExpressions,
        limit,
        offset,
      },
    })
    .execute()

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

  const [searchResponse, countsResponse] = await Promise.all([
    mainSearchPromise,
    countsPromise,
  ])

  const facetResults = mergeFacetCounts(
    searchResponse.body.facets,
    countsResponse?.body.facets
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
