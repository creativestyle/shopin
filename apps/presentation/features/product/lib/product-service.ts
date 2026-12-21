import {
  ProductPageResponse,
  ProductPageResponseSchema,
  ProductSlugSchema,
  VariantIdSchema,
} from '@core/contracts/product/product-page'
import {
  ProductStockResponse,
  ProductStockResponseSchema,
} from '@core/contracts/product/product-stock'
import { BaseService } from '@/lib/bff/services/base-service'
import type { BffCacheOptions } from '@/lib/bff/bff-cache-options'

/**
 * Service for product operations. Used only inside the product feature.
 */
export class ProductService extends BaseService {
  async getProductPage(
    slug: string,
    cacheOptions: BffCacheOptions,
    variantId?: string
  ): Promise<ProductPageResponse> {
    ProductSlugSchema.parse(slug)
    if (variantId) {
      VariantIdSchema.parse(variantId)
    }

    const data = await this.get<ProductPageResponse>(
      `/product/slug/${slug}/page`,
      {
        queryParams: variantId ? { variantId } : undefined,
        ...cacheOptions,
      }
    )
    return ProductPageResponseSchema.parse(data)
  }

  /** The variants' stock read now, never from a cache. */
  async getProductStock(
    productId: string,
    variantIds: string[]
  ): Promise<ProductStockResponse> {
    const data = await this.get<ProductStockResponse>(
      `/product/${encodeURIComponent(productId)}/stock`,
      { queryParams: { variantIds: variantIds.join(',') }, cache: 'no-store' }
    )
    return ProductStockResponseSchema.parse(data)
  }
}
