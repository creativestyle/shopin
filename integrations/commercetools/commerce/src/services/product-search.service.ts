import { Injectable, Inject, Scope } from '@nestjs/common'
import type { _SearchQuery } from '@commercetools/platform-sdk'
import type { Client } from '@integrations/commercetools-core'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { ProductSearchParams } from '@core/contracts/core/data-source-interfaces'
import {
  DEFAULT_SORT_OPTION,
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
import { executeFacetedSearch } from '../helpers/faceted-search'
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
    saleOnly: boolean
  ): _SearchQuery[] {
    const lowerQuery = query.toLowerCase()

    const textQuery = {
      or: [
        {
          wildcard: {
            field: 'name',
            language,
            value: `${lowerQuery}*`,
            caseInsensitive: true,
          },
        },
        {
          wildcard: {
            field: 'name',
            language,
            value: `* ${lowerQuery}*`,
            caseInsensitive: true,
          },
        },
      ],
    }

    return saleOnly
      ? [textQuery, { exists: { field: 'variants.prices.discounted' } }]
      : [textQuery]
  }

  async searchProducts({
    query,
    faceted = false,
    limit = SEARCH_POPUP_PRODUCT_LIMIT,
    page = MIN_PAGE,
    filters,
    priceMin,
    priceMax,
    sort = DEFAULT_SORT_OPTION,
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
    const queryParts = this.buildQueryParts(query, currentLanguage, saleOnly)
    const baseQuery =
      queryParts.length === 1 ? queryParts[0] : { and: queryParts }

    const attributeFilters = buildAttributeFilters(
      filters,
      currentLanguage,
      filterableAttributes
    )
    const postFilters = buildPostFilters(
      filters,
      currentLanguage,
      filterableAttributes,
      prices.priceCurrency,
      priceMin,
      priceMax
    )
    const sortExpressions = buildSortExpressions(sort, currentLanguage)
    const facets = buildFacets(currentLanguage, filterableAttributes)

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
      limit,
      offset,
      filterableAttributes,
      assortment,
    })

    return {
      products,
      facets: mappedFacets,
      priceRange,
      total,
    }
  }

  private async simpleSearch(
    query: string,
    limit: number,
    language: string,
    prices: PriceSelection,
    assortment: _SearchQuery | undefined
  ): Promise<ProductSearchResponse> {
    const [baseQuery] = this.buildQueryParts(query, language, false)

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
      ? await fetchProjectionsByIds(this.client, ids, language, prices)
      : []

    const products = mapProjectionsToCards(ids, projections, language)

    return {
      products,
      total: searchResponse.body.total ?? products.length,
    }
  }
}
