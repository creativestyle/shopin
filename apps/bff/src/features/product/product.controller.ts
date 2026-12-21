import { Controller, Get, Header } from '@nestjs/common'
import { ProductService } from './product.service'
import {
  ApiTags,
  ApiOkResponse,
  ApiNotFoundResponse,
  ApiQuery,
  ApiBadRequestResponse,
} from '@nestjs/swagger'
import {
  ProductPageResponse,
  ProductPageResponseSchema,
  ProductSlugSchema,
  VariantIdSchema,
} from '@core/contracts/product/product-page'
import {
  PRODUCT_STOCK_MAX_VARIANTS,
  ProductIdSchema,
  ProductStockResponse,
  ProductStockResponseSchema,
  ProductStockVariantIdsSchema,
} from '@core/contracts/product/product-stock'
import { ZodParam, ZodQuery } from '../../common/validation'

@Controller('product')
@ApiTags('product')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Get('slug/:productSlug/page')
  @ApiOkResponse({
    description: 'Product page data retrieved successfully',
  })
  @ApiNotFoundResponse({
    description: 'Product not found',
  })
  @ApiQuery({
    name: 'variantId',
    required: false,
    type: String,
    description: 'Optional variant id to select variant-specific data',
  })
  async getProductPage(
    @ZodParam(ProductSlugSchema, 'productSlug') productSlug: string,
    @ZodQuery(VariantIdSchema, 'variantId') variantId?: string
  ): Promise<ProductPageResponse> {
    return ProductPageResponseSchema.strip().parse(
      await this.productService.getProductPage(productSlug, variantId)
    )
  }

  @Get(':productId/stock')
  // Read when the page is viewed, so it may never come from a cache made before an order
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    description: "The variants' stock, read now",
  })
  @ApiBadRequestResponse({
    description: `No variant ids, or more than ${PRODUCT_STOCK_MAX_VARIANTS}`,
  })
  @ApiQuery({
    name: 'variantIds',
    required: true,
    type: String,
    description: `Comma-separated variant ids of the product, at most ${PRODUCT_STOCK_MAX_VARIANTS}`,
  })
  async getProductStock(
    @ZodParam(ProductIdSchema, 'productId') productId: string,
    @ZodQuery(ProductStockVariantIdsSchema, 'variantIds') variantIds: string[]
  ): Promise<ProductStockResponse> {
    return ProductStockResponseSchema.strip().parse(
      await this.productService.getProductStock(productId, variantIds)
    )
  }
}
