import { Inject, Injectable, Logger, Scope } from '@nestjs/common'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import {
  ProductGalleryMediaSchema,
  type ProductGalleryMedia,
} from '@core/contracts/product/product-gallery'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { LANGUAGE_TOKEN } from '@core/i18n'
import { DataSourceFactory } from '../../data-source/data-source.factory'

@Injectable({ scope: Scope.REQUEST })
export class ProductService {
  private readonly logger = new Logger(ProductService.name)

  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  async getProductPage(
    productSlug: string,
    variantId?: string
  ): Promise<ProductPageResponse> {
    const { productService } = this.dataSourceFactory.getServices()
    const response = await productService.getProduct(productSlug, variantId)
    const { product } = response
    const linked = await this.linkedMedia(product.id)

    return {
      breadcrumb: response.breadcrumb,
      product: {
        ...product,
        gallery: {
          ...product.gallery,
          media: this.knownMedia(product.id, [
            ...product.gallery.media,
            ...linked,
          ]),
        },
      },
      seo: response.seo,
    }
  }

  /** The CMS's media of the product; a CMS failure leaves the gallery with the commerce media. */
  private async linkedMedia(productId: string): Promise<unknown[]> {
    try {
      const { productMediaService } = this.dataSourceFactory.getServices()
      return await productMediaService.getProductMedia(
        productId,
        this.languageProvider.getCurrentLanguage()
      )
    } catch (error) {
      this.logger.warn(
        { err: error, productId },
        'Product media fetch failed; the gallery shows the commerce media only'
      )
      return []
    }
  }

  /** Leaves out an item the contract does not know, so one bad item cannot fail the product page. */
  private knownMedia(
    productId: string,
    media: unknown[]
  ): ProductGalleryMedia[] {
    return media.flatMap((item) => {
      const known = ProductGalleryMediaSchema.safeParse(item)
      if (known.success) {
        return [known.data]
      }
      this.logger.warn(
        { productId, type: (item as { type?: unknown } | null)?.type },
        'Gallery item left out: not a valid image, video or 360° view'
      )
      return []
    })
  }
}
