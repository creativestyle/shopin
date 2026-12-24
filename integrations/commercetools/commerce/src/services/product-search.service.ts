import { Injectable, Inject, Scope } from '@nestjs/common'
import type { _SearchQuery } from '@commercetools/platform-sdk'
import type { Client } from '@integrations/commercetools-core'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { ProductSearchParams } from '@core/contracts/core/data-source-interfaces'
import {
  defaultSort,
  MIN_PAGE,
  SEARCH_POPUP_PRODUCT_LIMIT,
} from '@config/constants'
import {
  buildPostFilters,
  buildFacets,
  buildSortExpressions,
  buildAttributeFilters,
} from '../helpers/product-collection-filters'
import { CommercetoolsStores, type PriceSelection } from '../config/stores'
import { assortmentFilter, withAssortment } from '../helpers/assortment'
import {
  executeFacetedSearch,
  SEARCH_RESULT_WINDOW,
} from '../helpers/faceted-search'
import { buildSearchTextQuery } from '../helpers/search-text-query'
import { onSaleIn } from '../helpers/price-scope'
import { mapProjectionsToCards } from '../mappers/search-results'
import { fetchProjectionsByIds } from '../helpers/fetch-projections'
import { FilterableAttributesCacheService } from './filterable-attributes-cache.service'

@Injectable({ scope: Scope.REQUEST })
export class ProductSearchService {
  constructor(
    @Inject(COMMERCETOOLS_CLIENT) private readonly client: Client,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly filterableAttributesCache: FilterableAttributesCacheService,
    private readonly stores: CommercetoolsStores
  ) {}

  private buildQueryParts(
    query: string,
    language: string,
    prices: PriceSelection,
    saleOnly: boolean
  ): _SearchQuery[] {
    const textQuery = buildSearchTextQuery(query, language)

    return saleOnly ? [textQuery, onSaleIn(prices)] : [textQuery]
  }

  async searchProducts({
    query,
    faceted = false,
    limit = SEARCH_POPUP_PRODUCT_LIMIT,
    page = MIN_PAGE,
    filters,
    priceMin,
    priceMax,
    sort = defaultSort('search'),
    saleOnly = false,
  }: ProductSearchParams): Promise<ProductSearchResponse> {
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const [prices, assortment] = await Promise.all([
      this.stores.priceSelection(currentLanguage),
      this.stores.assortment(currentLanguage).then(assortmentFilter),
    ])
    const offset = (page - 1) * limit

    if (!faceted && !saleOnly) {
      return this.simpleSearch(
        query,
        limit,
        currentLanguage,
        prices,
        assortment
      )
    }

    // Full faceted search (results page)
    const filterableAttributes =
      await this.filterableAttributesCache.getFilterableAttributes()
    const queryParts = this.buildQueryParts(
      query,
      currentLanguage,
      prices,
      saleOnly
    )
    // On sale after the facets, as every other filter, so Sale only takes no facet off the list; the counts follow it
    const baseQuery = buildSearchTextQuery(query, currentLanguage)

    const attributeFilters = buildAttributeFilters(
      filters,
      currentLanguage,
      filterableAttributes
    )
    const postFilters = buildPostFilters(
      filters,
      currentLanguage,
      filterableAttributes,
      prices,
      priceMin,
      priceMax
    )
    if (saleOnly) {
      postFilters.push(onSaleIn(prices))
    }
    const sortExpressions = buildSortExpressions(sort, currentLanguage, prices)
    const facets = buildFacets(currentLanguage, filterableAttributes, prices)

    const hasActiveFilters =
      attributeFilters.length > 0 ||
      priceMin !== undefined ||
      priceMax !== undefined ||
      saleOnly

    const countQueryParts = [...queryParts, ...attributeFilters]
    const countQuery =
      countQueryParts.length === 1
        ? countQueryParts[0]
        : { and: countQueryParts }

    const {
      products,
      facets: mappedFacets,
      priceRange,
      total,
    } = await executeFacetedSearch({
      client: this.client,
      baseQuery,
      countQuery,
      hasActiveFilters,
      postFilters,
      facets,
      sortExpressions,
      language: currentLanguage,
      prices,
      storeKey: this.stores.storeKey(currentLanguage),
      limit,
      offset,
      searchWindow: true,
      filterableAttributes,
      assortment,
    })

    return {
      products,
      facets: mappedFacets,
      priceRange,
      total,
      maxPageableResults: SEARCH_RESULT_WINDOW,
    }
  }

  private async simpleSearch(
    query: string,
    limit: number,
    language: string,
    prices: PriceSelection,
    assortment: _SearchQuery | undefined
  ): Promise<ProductSearchResponse> {
    const [baseQuery] = this.buildQueryParts(query, language, prices, false)

    const searchResponse = await this.client
      .products()
      .search()
      .post({
        body: {
          query: withAssortment(baseQuery, assortment),
          limit,
          offset: 0,
        },
      })
      .execute()

    const results = searchResponse.body.results || []
    const ids = results.map((r) => r.id)

    const projections = ids.length
      ? await fetchProjectionsByIds(
          this.client,
          ids,
          language,
          prices,
          this.stores.storeKey(language)
        )
      : []

    const products = mapProjectionsToCards(ids, projections, language)

    return {
      products,
      total: searchResponse.body.total ?? products.length,
    }
  }
}
