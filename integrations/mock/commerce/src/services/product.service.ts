import { Injectable, Inject, NotFoundException } from '@nestjs/common'
import { MOCK_API, MockApi } from '../client/client.module'
import { LANGUAGE_TOKEN, resolveCurrencyFromLanguage } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductResponse } from '@core/contracts/product/product'
import { generateSeed } from '../helpers/generateSeed'
import {
  createShopinProductDetails,
  getSearchCatalogueName,
} from '../generators'
import { buildCategoryPath, buildProductPath } from '@config/constants'

// A slug starting with this finds no product, so the not-found page can be shown
const NO_PRODUCT_PREFIX = 'zzz'

@Injectable()
export class ProductService {
  constructor(
    @Inject(MOCK_API) private readonly mockApi: MockApi,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  async getProduct(
    productSlug: string,
    variantId?: string
  ): Promise<ProductResponse> {
    if (productSlug.toLocaleLowerCase().startsWith(NO_PRODUCT_PREFIX)) {
      throw new NotFoundException(`Product not found for slug: ${productSlug}`)
    }
    const faker = this.mockApi.getFaker()
    faker.seed(generateSeed(productSlug))
    const productBase = createShopinProductDetails(faker, variantId)
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const product = {
      ...productBase,
      name:
        getSearchCatalogueName(productSlug, currentLanguage) ??
        productBase.name,
      price: productBase.price && { ...productBase.price, currency },
    }
    return {
      product,
      breadcrumb: [
        {
          label: faker.commerce.department(),
          path: buildCategoryPath(
            faker.helpers
              .slugify(faker.commerce.department())
              .toLocaleLowerCase()
          ),
        },
        { label: product.name, path: buildProductPath(product.slug) },
      ],
    }
  }
}
