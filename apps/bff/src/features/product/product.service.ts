import { Injectable } from '@nestjs/common'
import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import type { ProductStockResponse } from '@core/contracts/product/product-stock'
import { DataSourceFactory } from '../../data-source/data-source.factory'

@Injectable()
export class ProductService {
  constructor(private readonly dataSourceFactory: DataSourceFactory) {}

  async getProductPage(
    productSlug: string,
    variantId?: string
  ): Promise<ProductPageResponse> {
    const { productService } = this.dataSourceFactory.getServices()
    const response = await productService.getProduct(productSlug, variantId)

    return {
      breadcrumb: response.breadcrumb,
      product: response.product,
      seo: response.seo,
    }
  }

  /** The variants' stock as the page shows it, capped like there; a variant no longer sold has none. */
  async getProductStock(
    productId: string,
    variantIds: string[]
  ): Promise<ProductStockResponse> {
    const { productService } = this.dataSourceFactory.getServices()
    const statuses = await productService.getSaleStatus(
      variantIds.map((variantId) => ({ productId, variantId }))
    )

    return {
      variants: variantIds.map((id, index) => {
        const status = statuses[index]
        if (!status?.sold) {
          return { id, availableQuantity: 0 }
        }
        return status.availableQuantity === undefined
          ? { id }
          : {
              id,
              availableQuantity: Math.min(
                status.availableQuantity,
                CART_LINE_ITEM_MAX_QUANTITY
              ),
            }
      }),
    }
  }
}
