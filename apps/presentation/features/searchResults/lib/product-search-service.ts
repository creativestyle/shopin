import { BaseService } from '@/lib/bff/services/base-service'
import type { BffCacheOptions } from '@/lib/bff/bff-cache-options'
import {
  ProductSearchQuerySchema,
  ProductSearchResponseSchema,
  type ProductSearchResponse,
} from '@core/contracts/product-search/product-search'

export interface ProductSearchParams {
  query: string
  limit?: number
  page?: number
  filters?: Record<string, string[]>
  priceMin?: number
  priceMax?: number
  sort?: string
  saleOnly?: boolean
}

import { SEARCH_POPUP_PRODUCT_LIMIT } from '@config/constants'

export class ProductSearchBffService extends BaseService {
  async searchProducts(
    {
      query,
      limit = SEARCH_POPUP_PRODUCT_LIMIT,
      page,
      filters,
      priceMin,
      priceMax,
      sort,
      saleOnly,
    }: ProductSearchParams,
    cacheOptions?: BffCacheOptions
  ): Promise<ProductSearchResponse> {
    ProductSearchQuerySchema.parse(query)

    const queryParams: Record<
      string,
      string | number | boolean | null | undefined
    > = {
      query,
      limit,
    }
    if (page !== undefined) {
      queryParams.page = page
    }
    if (filters && Object.keys(filters).length > 0) {
      queryParams.filters = JSON.stringify(filters)
    }
    if (priceMin !== undefined) {
      queryParams.priceMin = priceMin
    }
    if (priceMax !== undefined) {
      queryParams.priceMax = priceMax
    }
    if (sort) {
      queryParams.sort = sort
    }
    if (saleOnly) {
      queryParams.saleOnly = true
    }

    const data = await this.get<ProductSearchResponse>('productSearch', {
      queryParams,
      ...cacheOptions,
    })

    return ProductSearchResponseSchema.parse(data)
  }
}
