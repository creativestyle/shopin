import { Injectable } from '@nestjs/common'
import {
  orderPriceBounds,
  type ProductCollectionPageResponse,
  type Filters,
} from '@core/contracts/product-collection/product-collection-page'
import { withDistinctFacetLabels } from '@core/contracts/product-collection/facet'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { defaultSort, type SortOption } from '@config/constants'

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
    const prices = orderPriceBounds({ priceMin, priceMax })
    const response = await productCollectionService.getProductCollection(
      productCollectionSlug,
      page,
      limit,
      sort,
      filters,
      saleOnly,
      prices.priceMin,
      prices.priceMax
    )

    return {
      breadcrumb: response.breadcrumb,
      productList: response.productList,
      total: response.total,
      facets: response.facets && withDistinctFacetLabels(response.facets),
      priceRange: response.priceRange,
      categoryTree: response.categoryTree,
      currentCategoryId: response.currentCategoryId,
      categoryName: response.categoryName,
      slugByLocale: response.slugByLocale,
      seo: response.seo,
    }
  }
}
