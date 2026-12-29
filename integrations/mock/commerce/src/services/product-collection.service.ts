import { Injectable, Inject, NotFoundException } from '@nestjs/common'
import { MOCK_API, MockApi } from '../client/client.module'
import { LANGUAGE_TOKEN, resolveCurrencyFromLanguage } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductCollectionResponse } from '@core/contracts/product-collection/product-collection'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'
import {
  buildCategoryPath,
  ITEMS_PER_PAGE,
  MIN_PAGE,
  defaultSort,
  type SortOption,
} from '@config/constants'
import { generateSeed } from '../helpers/generateSeed'
import { isInMainNavigation } from './navigation.service'
import {
  createShopinProductCardForSlug,
  createShopinProductCardList,
  PRODUCT_IN_TWO_CATEGORIES,
  generateMockCategoryTree,
  canonicalCategorySlug,
  LOCALIZED_CATEGORY,
  buildFacetsFromProducts,
  withShopinVariantSummary,
  isInMockAssortment,
  isMockCategorySlug,
  STORE_ASSORTMENT,
  STORE_PRODUCT_DATA,
  withStoreCardData,
  CURRENCY_PRICES,
  withCurrencyCardPrice,
  type ProductCardWithAttributes,
} from '../generators'
import {
  calculatePriceRange,
  filterProductCards,
  sortProductCards,
} from '../helpers/product-card-filters'

@Injectable()
export class ProductCollectionService {
  constructor(
    @Inject(MOCK_API) private readonly mockApi: MockApi,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  async getProductCollection(
    requestedSlug: string,
    page: number = MIN_PAGE,
    limit: number = ITEMS_PER_PAGE,
    sort: SortOption = defaultSort('category'),
    filters?: Filters,
    saleOnly: boolean = false,
    priceMin?: number,
    priceMax?: number
  ): Promise<ProductCollectionResponse> {
    const productCollectionSlug = canonicalCategorySlug(requestedSlug)
    const faker = this.mockApi.getFaker()
    if (
      !isMockCategorySlug(faker, productCollectionSlug) &&
      !isInMainNavigation(faker, productCollectionSlug)
    ) {
      throw new NotFoundException(
        `Category not found for slug: ${requestedSlug}`
      )
    }
    faker.seed(generateSeed(productCollectionSlug))
    const category = faker.commerce.department()
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const currency = resolveCurrencyFromLanguage(currentLanguage)
    const slugByLocale =
      productCollectionSlug === LOCALIZED_CATEGORY.slugByLocale['en-US']
        ? LOCALIZED_CATEGORY.slugByLocale
        : undefined
    const linkedSlug = slugByLocale?.[currentLanguage] ?? productCollectionSlug

    faker.seed(generateSeed(`${productCollectionSlug}-categories`))
    const { categoryTree, currentCategoryId } = generateMockCategoryTree(
      faker,
      linkedSlug,
      category
    )

    faker.seed(generateSeed(`${productCollectionSlug}-all`))
    // The currency fixtures alone, so its range and order are theirs
    const generatedProducts =
      productCollectionSlug === CURRENCY_PRICES.categorySlug
        ? []
        : createShopinProductCardList(faker, 100)
    const allProducts = [
      ...this.fixtureProducts(productCollectionSlug),
      ...generatedProducts,
    ]
      .filter((p) => isInMockAssortment(currentLanguage, p.slug))
      .map((p) =>
        withCurrencyCardPrice(withStoreCardData(p, currentLanguage), currency)
      )

    const priceRange = calculatePriceRange(allProducts, currency)
    const filteredProducts = sortProductCards(
      filterProductCards(allProducts, {
        filters,
        saleOnly,
        priceMin,
        priceMax,
      }),
      sort
    )

    const facets = buildFacetsFromProducts(
      allProducts,
      filteredProducts,
      currentLanguage
    )

    const total = filteredProducts.length

    const offset = (page - 1) * limit
    const paginatedProducts = withShopinVariantSummary(
      faker,
      filteredProducts.slice(offset, offset + limit),
      (slug, variantId) => isInMockAssortment(currentLanguage, slug, variantId)
    )

    const productList = paginatedProducts.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      price: p.price && { ...p.price, currency },
      image: p.image,
      variantId: p.variantId,
      variantCount: p.variantCount,
    }))

    return {
      productList,
      breadcrumb: [{ label: category, path: buildCategoryPath(linkedSlug) }],
      total,
      facets,
      priceRange,
      categoryTree,
      currentCategoryId,
      ...(slugByLocale && { slugByLocale }),
    }
  }

  /** The fixture products the category lists before its generated ones; re-seeds faker. */
  private fixtureProducts(slug: string): ProductCardWithAttributes[] {
    const faker = this.mockApi.getFaker()
    if (PRODUCT_IN_TWO_CATEGORIES.categorySlugs.includes(slug)) {
      return [
        createShopinProductCardForSlug(faker, PRODUCT_IN_TWO_CATEGORIES.slug),
      ]
    }
    if (slug === STORE_ASSORTMENT.categorySlug) {
      return [
        STORE_ASSORTMENT.productOutsideAssortment,
        STORE_ASSORTMENT.productWithExcludedVariant,
      ].map((fixture) => createShopinProductCardForSlug(faker, fixture))
    }
    if (slug === CURRENCY_PRICES.categorySlug) {
      // In neither currency's price order, so a sort that is not applied shows
      return [
        CURRENCY_PRICES.chair,
        CURRENCY_PRICES.lamp,
        CURRENCY_PRICES.desk,
      ].map((fixture) => createShopinProductCardForSlug(faker, fixture))
    }
    if (slug === STORE_PRODUCT_DATA.categorySlug) {
      return [
        STORE_PRODUCT_DATA.tailoredProduct,
        STORE_PRODUCT_DATA.storePricedProduct,
      ].map((fixture) => createShopinProductCardForSlug(faker, fixture))
    }
    return []
  }
}
