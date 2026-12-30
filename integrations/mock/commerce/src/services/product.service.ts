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
  getMockProductContent,
  getSearchCatalogueName,
  getShopinSaleStatus,
  getSlugStock,
  isInMockAssortment,
  isMockProductSlug,
  withStoreProductData,
  withCurrencyProductPrice,
  withProductMedia,
} from '../generators'
import { isProductIdInMockAssortment } from '../helpers/product-in-assortment'
import { getMockStock } from '../helpers/product-stock'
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
    const faker = this.mockApi.getFaker()
    if (
      !isMockProductSlug(faker, productSlug) ||
      !isInMockAssortment(currentLanguage, productSlug)
    ) {
      throw new NotFoundException(`Product not found for slug: ${productSlug}`)
    }
    const inAssortment = (id: string) =>
      isInMockAssortment(currentLanguage, productSlug, id)
    faker.seed(generateSeed(productSlug))
    // A variant the store does not sell opens the product's default variant
    const productBase = createShopinProductDetails(
      faker,
      variantId && inAssortment(variantId) ? variantId : undefined,
      inAssortment
    )
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const { product: storeProduct, seo } = withStoreProductData(
      withProductMedia(
        withCurrencyProductPrice(productBase, productSlug, currency),
        productSlug
      ),
      productSlug,
      currentLanguage
    )
    const variants = storeProduct.variants?.filter((v) => inAssortment(v.id))
    const defaultVariantId = variants?.[0]?.id ?? storeProduct.variantId
    const product = {
      ...storeProduct,
      ...getMockProductContent(currentLanguage),
      slug: productSlug,
      name:
        getSearchCatalogueName(productSlug, currentLanguage) ??
        storeProduct.name,
      price: storeProduct.price && { ...storeProduct.price, currency },
      variants: variants?.map((variant) => {
        const availableQuantity = getSlugStock(
          productSlug,
          variant.id,
          defaultVariantId
        )
        return availableQuantity === undefined
          ? variant
          : { ...variant, availableQuantity }
      }),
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
        : this.stockFixtureStatus(getFaker, variant)
    )
  }

  /** A stock fixture's status, else the reorder fixtures' (or sold with no stock tracked). */
  private stockFixtureStatus(
    getFaker: () => ReturnType<MockApi['getFaker']>,
    variant: VariantReference
  ): VariantSaleStatus {
    const stock = getMockStock(getFaker, variant.productId, variant.variantId)
    return stock
      ? { sold: true, availableQuantity: stock.availableQuantity }
      : getShopinSaleStatus(variant)
  }
}
