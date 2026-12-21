import { Injectable, Inject, NotFoundException } from '@nestjs/common'
import { MOCK_API, MockApi } from '../client/client.module'
import { LANGUAGE_TOKEN, resolveCurrencyFromLanguage } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductResponse } from '@core/contracts/product/product'
import type {
  VariantReference,
  VariantSaleStatus,
} from '@core/contracts/product/variant-sale-status'
import { generateSeed } from '../helpers/generateSeed'
import { isNoProduct } from '../helpers/no-product'
import {
  createShopinProductDetails,
  getSearchCatalogueName,
  getShopinSaleStatus,
  isInMockAssortment,
  withStoreProductData,
} from '../generators'
import { isProductIdInMockAssortment } from '../helpers/product-in-assortment'
import { buildCategoryPath, buildProductPath } from '@config/constants'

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
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    if (
      isNoProduct(productSlug) ||
      !isInMockAssortment(currentLanguage, productSlug)
    ) {
      throw new NotFoundException(`Product not found for slug: ${productSlug}`)
    }
    const inAssortment = (id: string) =>
      isInMockAssortment(currentLanguage, productSlug, id)
    const faker = this.mockApi.getFaker()
    faker.seed(generateSeed(productSlug))
    // A variant the store does not sell opens the product's default variant
    const productBase = createShopinProductDetails(
      faker,
      variantId && inAssortment(variantId) ? variantId : undefined,
      inAssortment
    )
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const { product: storeProduct, seo } = withStoreProductData(
      productBase,
      productSlug,
      currentLanguage
    )
    const product = {
      ...storeProduct,
      name:
        getSearchCatalogueName(productSlug, currentLanguage) ??
        storeProduct.name,
      price: storeProduct.price && { ...storeProduct.price, currency },
      variants: storeProduct.variants?.filter((v) => inAssortment(v.id)),
    }
    return {
      product,
      ...(seo && { seo }),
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

  async getSaleStatus(
    variants: VariantReference[]
  ): Promise<VariantSaleStatus[]> {
    const language = this.languageProvider.getCurrentLanguage()
    const getFaker = () => this.mockApi.getFaker()
    return variants.map((variant) =>
      isNoProduct(variant.productId) ||
      !isProductIdInMockAssortment(
        getFaker,
        language,
        variant.productId,
        variant.variantId
      )
        ? { sold: false }
        : getShopinSaleStatus(variant)
    )
  }
}
