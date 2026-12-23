import type { MockApi } from '../client/client.module'
import { BEST_SELLERS } from './shopin-best-sellers'
import { LOCALIZED_CATEGORY } from './shopin-category-tree'
import { CURRENCY_PRICES } from './shopin-currency-prices'
import { PRODUCT_IN_TWO_CATEGORIES } from './shopin-product-cards'
import { LIMITED_STOCK_PRODUCT_ID, STOCK_PRODUCTS } from './shopin-sale-status'
import { SEARCH_CATALOGUE } from './shopin-search-catalogue'
import { STORE_ASSORTMENT } from './shopin-store-assortment'
import { STORE_PRODUCT_DATA } from './shopin-store-product-data'

type Faker = ReturnType<MockApi['getFaker']>

const FIXTURE_PRODUCTS: readonly string[] = [
  'e2e-regular-product',
  'e2e-discounted-product',
  ...SEARCH_CATALOGUE.map(({ slug }) => slug),
  PRODUCT_IN_TWO_CATEGORIES.slug,
  STORE_ASSORTMENT.productOutsideAssortment,
  STORE_ASSORTMENT.productWithExcludedVariant,
  STORE_PRODUCT_DATA.tailoredProduct,
  STORE_PRODUCT_DATA.storePricedProduct,
  CURRENCY_PRICES.lamp,
  CURRENCY_PRICES.chair,
  CURRENCY_PRICES.desk,
  BEST_SELLERS.most,
  BEST_SELLERS.tieNewer,
  BEST_SELLERS.tieOlder,
  BEST_SELLERS.fewest,
  ...Object.values(STOCK_PRODUCTS),
  LIMITED_STOCK_PRODUCT_ID,
]

const FIXTURE_CATEGORIES: readonly string[] = [
  'women',
  ...Object.values(LOCALIZED_CATEGORY.slugByLocale),
  ...PRODUCT_IN_TWO_CATEGORIES.categorySlugs,
  STORE_ASSORTMENT.categorySlug,
  STORE_PRODUCT_DATA.categorySlug,
  CURRENCY_PRICES.categorySlug,
  BEST_SELLERS.categorySlug,
]

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/

/** Whether the slug is one word of each list, in order: the generators build slugs from faker's words, each a single one. */
const isBuiltFrom = (slug: string, ...lists: (readonly string[])[]) =>
  new RegExp(
    `^${lists.map((words) => `(${words.join('|')})`).join('-')}$`.toLowerCase()
  ).test(slug)

/** Whether the mock has a product at this slug: a fixture or a generated name (adjective-material-product). */
export function isMockProductSlug(faker: Faker, slug: string): boolean {
  const { adjective, material, product } =
    faker.definitions.commerce.product_name
  return (
    FIXTURE_PRODUCTS.includes(slug) ||
    isBuiltFrom(slug, adjective, material, product) ||
    // Cart and order lines link by product id: they know no slug
    UUID.test(slug)
  )
}

/** Whether the mock has a category at this slug: a fixture, department or adjective-department; the navigation has more. */
export function isMockCategorySlug(faker: Faker, slug: string): boolean {
  const { department, product_name } = faker.definitions.commerce
  return (
    FIXTURE_CATEGORIES.includes(slug) ||
    isBuiltFrom(slug, department) ||
    isBuiltFrom(slug, product_name.adjective, department)
  )
}
