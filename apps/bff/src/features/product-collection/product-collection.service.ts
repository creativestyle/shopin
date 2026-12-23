import { Injectable } from '@nestjs/common'
import {
  offeredSort,
  offeredSorts,
  type ProductCollectionPageResponse,
  type Filters,
} from '@core/contracts/product-collection/product-collection-page'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { defaultSort, type ListingSortOption } from '@config/constants'

@Injectable()
export class ProductCollectionService {
  constructor(private readonly dataSourceFactory: DataSourceFactory) {}

  async getProductCollectionPage(
    productCollectionSlug: string,
    page: number,
    limit: number,
    sort: ListingSortOption = defaultSort('category'),
    filters?: Filters,
    saleOnly: boolean = false,
    priceMin?: number,
    priceMax?: number
  ): Promise<ProductCollectionPageResponse> {
    const { productCollectionService } = this.dataSourceFactory.getServices()
    // An optional sort only where the integration says it sorts by it
    const sorts = offeredSorts('category', productCollectionService.sorts)
    const response = await productCollectionService.getProductCollection(
      productCollectionSlug,
      page,
      limit,
      offeredSort('category', sorts, sort),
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
      sorts,
    }
  }
}
