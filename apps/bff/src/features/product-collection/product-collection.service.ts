import { Injectable } from '@nestjs/common'
import type {
  ProductCollectionPageResponse,
  Filters,
} from '@core/contracts/product-collection/product-collection-page'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import {
  defaultSort,
  SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
  type SortOption,
} from '@config/constants'

@Injectable()
export class ProductCollectionService {
  constructor(private readonly dataSourceFactory: DataSourceFactory) {}

  async getProductCollectionPage(
    productCollectionSlug: string,
    page: number,
    limit: number,
    sort: SortOption = defaultSort('category'),
    filters?: Filters,
    saleOnly: boolean = false,
    priceMin?: number,
    priceMax?: number
  ): Promise<ProductCollectionPageResponse> {
    const { productCollectionService } = this.dataSourceFactory.getServices()
    const response = await productCollectionService.getProductCollection(
      productCollectionSlug,
      page,
      limit,
      sort,
      filters,
      saleOnly,
      priceMin,
      priceMax
    )

    return {
      breadcrumb: response.breadcrumb,
      productList: response.productList,
      total: response.total,
      facets: response.facets,
      priceRange: response.priceRange,
      categoryTree: response.categoryTree,
      currentCategoryId: response.currentCategoryId,
      categoryName: response.categoryName,
      slugByLocale: response.slugByLocale,
      seo: response.seo,
      sortOptions: SORT_OPTIONS_BY_LISTING.category.filter(
        (option) => option !== SORT_OPTIONS.BEST_SELLING || response.bestSelling
      ),
    }
  }
}
