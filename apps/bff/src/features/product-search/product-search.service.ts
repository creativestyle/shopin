import { Injectable, Inject, Scope } from '@nestjs/common'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '../../common/language/language.provider'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { SearchProductsOptions } from '@core/contracts/product-search/search-provider'
import { orderPriceBounds } from '@core/contracts/product-collection/product-collection-page'
import { withDistinctFacetLabels } from '@core/contracts/product-collection/facet'
import { DataSourceFactory } from '../../data-source/data-source.factory'

export type SearchProductsParams = Omit<SearchProductsOptions, 'language'>

@Injectable({ scope: Scope.REQUEST })
export class ProductSearchService {
  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  async searchProducts(
    params: SearchProductsParams
  ): Promise<ProductSearchResponse> {
    const language = this.languageProvider.getCurrentLanguage()
    const { query, limit, page, filters, sort, saleOnly } = params
    const { priceMin, priceMax } = orderPriceBounds(params)

    const [searchResult, suggestions] = await Promise.all([
      this.dataSourceFactory.getServices().searchService.searchProducts({
        query,
        language,
        limit,
        page,
        filters,
        priceMin,
        priceMax,
        sort,
        saleOnly,
      }),
      this.dataSourceFactory
        .getServices()
        .searchService.getSuggestions(query, language),
    ])

    return {
      suggestions,
      products: searchResult.products,
      facets:
        searchResult.facets && withDistinctFacetLabels(searchResult.facets),
      priceRange: searchResult.priceRange,
      total: searchResult.total,
      maxPageableResults: searchResult.maxPageableResults,
    }
  }
}
