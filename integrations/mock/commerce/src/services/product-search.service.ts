import { Injectable, Inject } from '@nestjs/common'
import { MOCK_API, MockApi } from '../client/client.module'
import { LANGUAGE_TOKEN, resolveCurrencyFromLanguage } from '@core/i18n'
import { defaultSort, ITEMS_PER_PAGE, MIN_PAGE } from '@config/constants'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductSearchParams } from '@core/contracts/core/data-source-interfaces'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import { generateSeed } from '../helpers/generateSeed'
import {
  createShopinProductCardList,
  createShopinProductCardForSlug,
  buildFacetsFromProducts,
  findSearchCatalogueProducts,
  withShopinVariantSummary,
  isInMockAssortment,
  STORE_ASSORTMENT,
  type ProductCardWithAttributes,
} from '../generators'
import {
  calculatePriceRange,
  filterProductCards,
  sortProductCards,
} from '../helpers/product-card-filters'

const MIN_MATCH_COUNT = 8
const MAX_MATCH_COUNT = 60
// Terms starting with this match nothing, so the empty search state can be shown
const NO_MATCH_PREFIX = 'zzz'
const MIN_FIXTURE_TERM_LENGTH = 3

/** An assortment fixture joins a search whose term (3+ characters) starts a word of its name. */
export function nameMatchesFixtureTerm(name: string, term: string): boolean {
  const normalized = term.trim().toLocaleLowerCase()
  return (
    normalized.length >= MIN_FIXTURE_TERM_LENGTH &&
    ` ${name.toLocaleLowerCase()}`.includes(` ${normalized}`)
  )
}

/** The mock's own product search; the BFF's neutral search adapter serves results and suggestions from it. */
@Injectable()
export class ProductSearchService {
  constructor(
    @Inject(MOCK_API) private readonly mockApi: MockApi,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  /** Deterministic per query, so repeated searches and suggestions stay in sync. */
  private generateMatches(query: string): ProductCardWithAttributes[] {
    const term = query.trim()
    if (!term || term.toLocaleLowerCase().startsWith(NO_MATCH_PREFIX)) {
      return []
    }

    const catalogueMatches = findSearchCatalogueProducts(
      term,
      this.languageProvider.getCurrentLanguage()
    )
    const faker = this.mockApi.getFaker()
    if (catalogueMatches.length > 0) {
      return catalogueMatches.map(({ slug, name }) => {
        const card = createShopinProductCardForSlug(faker, slug)
        return { ...card, name, image: { ...card.image, alt: name } }
      })
    }

    faker.seed(generateSeed(`search-${term.toLocaleLowerCase()}`))

    const count = faker.number.int({
      min: MIN_MATCH_COUNT,
      max: MAX_MATCH_COUNT,
    })
    const label = term.charAt(0).toLocaleUpperCase() + term.slice(1)

    const generated = createShopinProductCardList(faker, count).map(
      (product) => {
        const name = `${faker.commerce.productAdjective()} ${label} ${faker.commerce.product()}`
        return {
          ...product,
          name,
          slug: faker.helpers.slugify(name).toLocaleLowerCase(),
          image: { ...product.image, alt: name },
        }
      }
    )
    const fixtures = [
      STORE_ASSORTMENT.productOutsideAssortment,
      STORE_ASSORTMENT.productWithExcludedVariant,
    ]
      .map((slug) => createShopinProductCardForSlug(faker, slug))
      .filter((card) => nameMatchesFixtureTerm(card.name, term))
    return [...fixtures, ...generated]
  }

  async searchProducts(
    options: ProductSearchParams
  ): Promise<ProductSearchResponse> {
    const {
      query,
      limit = ITEMS_PER_PAGE,
      page = MIN_PAGE,
      filters,
      priceMin,
      priceMax,
      saleOnly,
      sort = defaultSort('search'),
    } = options

    const language = this.languageProvider.getCurrentLanguage()
    const allProducts = this.generateMatches(query).filter((p) =>
      isInMockAssortment(language, p.slug)
    )
    if (allProducts.length === 0) {
      return { products: [], facets: [], total: 0 }
    }

    const currency = resolveCurrencyFromLanguage(language)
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

    const facets = buildFacetsFromProducts(allProducts, filteredProducts)
    const offset = (page - 1) * limit
    const pageProducts = withShopinVariantSummary(
      this.mockApi.getFaker(),
      filteredProducts.slice(offset, offset + limit),
      (slug, variantId) => isInMockAssortment(language, slug, variantId)
    )

    return {
      products: pageProducts.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        price: p.price && { ...p.price, currency },
        image: p.image,
        variantId: p.variantId,
        variantCount: p.variantCount,
      })),
      facets,
      priceRange,
      total: filteredProducts.length,
    }
  }
}
