import assert from 'node:assert/strict'
import { before, it } from 'node:test'
import { UnauthorizedException } from '@nestjs/common'
import { commerceCatalogContract } from '@core/integration-kit/testing'
import {
  CURRENCY_PRICES,
  DISCONTINUED_PRODUCT_ID,
  LIMITED_STOCK_PRODUCT_ID,
  PRODUCT_IN_TWO_CATEGORIES,
  SEARCH_CATALOGUE,
  STORE_ASSORTMENT,
  STORE_PRODUCT_DATA,
} from '../generators'
import * as services from '../services'

let fakers: Record<string, unknown>
before(async () => {
  const { faker, fakerDE } = await import('@faker-js/faker')
  fakers = { 'en-US': faker, 'de-DE': fakerDE }
})

function catalog(language = 'en-US') {
  const api = { getFaker: () => fakers[language] } as never
  const lang = { getCurrentLanguage: () => language } as never
  return {
    storeConfigService: new services.StoreConfigService(lang),
    navigationService: new services.NavigationService(api),
    productCollectionService: new services.ProductCollectionService(api, lang),
    productSearchService: new services.ProductSearchService(api, lang),
    productService: new services.ProductService(api, lang),
  }
}

/** The last path segment of every value under `key`, at any depth */
const slugsIn = (node: unknown, key: string): string[] =>
  Object.entries(node ?? {}).flatMap(([name, value]) =>
    name === key && typeof value === 'string'
      ? [value.split('/').at(-1)!]
      : typeof value === 'object'
        ? slugsIn(value, key)
        : []
  )

for (const slug of [
  '',
  'sleek-chair',
  'sleek-bamboo-chair-2',
  'Sleek-Bamboo-Chair',
  'sleek-shirt-chair',
  '2f1c1c1e-0000-4000-8000-00000000000',
  DISCONTINUED_PRODUCT_ID,
]) {
  it(`finds no product at "${slug}"`, () =>
    assert.rejects(catalog().productService.getProduct(slug), { status: 404 }))
}
for (const slug of ['', 'beauty-999', 'beauty-sleek', 'Beauty', 'soft-tasty']) {
  it(`finds no category at "${slug}"`, async () => {
    const found = catalog().productCollectionService.getProductCollection(slug)
    await assert.rejects(found, { status: 404 })
  })
}

for (const language of ['en-US', 'de-DE'] as const) {
  it(
    `opens every link of its own answers under its slug in ${language}`,
    { timeout: 60_000 },
    async () => {
      const s = catalog(language)
      const list = s.productCollectionService
      const navigation = await s.navigationService.getNavigation()
      // With a cart line's: the mock cart links a product by its id
      const products = new Set([
        '2f1c1c1e-0000-4000-8000-000000000000',
        LIMITED_STOCK_PRODUCT_ID,
      ])
      const categories = new Set(slugsIn(navigation, 'href'))
      assert.ok(categories.size > 100)
      slugsIn(navigation, 'slug').forEach((slug) => products.add(slug))

      // No link leads to the fixtures' categories
      for (const slug of [
        ...PRODUCT_IN_TWO_CATEGORIES.categorySlugs,
        STORE_ASSORTMENT.categorySlug,
        STORE_PRODUCT_DATA.categorySlug,
        CURRENCY_PRICES.categorySlug,
      ]) {
        categories.add(slug)
      }

      const opened = [...categories]
      for (const slug of opened) {
        const page = await list.getProductCollection(slug, 1, 5)
        assert.deepEqual(slugsIn(page.breadcrumb, 'path'), [slug])
        assert.equal(page.categoryTree?.[0]?.slug, slug)
        slugsIn(page.categoryTree, 'slug').forEach((c) => categories.add(c))
        slugsIn(page.productList, 'slug').forEach((p) => products.add(p))
      }
      const names = SEARCH_CATALOGUE.map(({ text }) => text[language].name)
      for (const query of ['öl & essig', ...names]) {
        const found = await s.productSearchService.searchProducts({ query })
        assert.ok(found.products.length > 0)
        slugsIn(found.products, 'slug').forEach((p) => products.add(p))
      }
      for (const slug of products) {
        const { product, breadcrumb } = await s.productService.getProduct(slug)
        assert.equal(product.slug, slug)
        categories.add(slugsIn(breadcrumb, 'path')[0]!)
      }
      opened.forEach((slug) => categories.delete(slug))
      for (const slug of categories) {
        await list.getProductCollection(slug, 1, 1)
      }
    }
  )
}

it('links a category by its slug in the current language, whichever slug was asked for', async () => {
  for (const slug of ['e2e-journeys', 'e2e-reisen']) {
    const page =
      await catalog('de-DE').productCollectionService.getProductCollection(slug)
    assert.deepEqual(slugsIn(page.breadcrumb, 'path'), ['e2e-reisen'])
    assert.equal(page.categoryTree?.[0]?.slug, 'e2e-reisen')
  }
})

it('is named by the catalog contract when any slug opens the same page', async () => {
  const s = catalog()
  const product = await s.productService.getProduct('e2e-regular-product')
  const page = await s.productCollectionService.getProductCollection('women')
  s.productService.getProduct = async () => product
  s.productCollectionService.getProductCollection = async () => ({
    ...page,
    productList: page.productList.slice(0, 2),
  })
  assert.deepEqual(await commerceCatalogContract(s), [
    // The stub answers every page alike, so best-selling's pages repeat it
    'getProductCollection threw: best-selling pages of 2 repeat or skip a product',
    'getProduct threw: an unknown slug gets an answer, not status 404',
    'getProductCollection threw: an unknown slug gets an answer, not status 404',
    'getProduct threw: a product under another slug',
  ])
})

it('is told by the catalog contract what an unknown slug got instead of a 404', async () => {
  const s = catalog()
  const product = s.productService.getProduct.bind(s.productService)
  const list = s.productCollectionService
  const collection = list.getProductCollection.bind(list)
  s.productService.getProduct = async (slug) => {
    if (slug === 'contract-no-such-slug') {
      throw new TypeError('no name to map')
    }
    return product(slug)
  }
  list.getProductCollection = async (slug, ...rest) => {
    if (slug === 'contract-no-such-slug') {
      throw new UnauthorizedException()
    }
    return collection(slug, ...rest)
  }
  assert.deepEqual(await commerceCatalogContract(s), [
    'getProduct threw: no name to map',
    'getProductCollection threw: an unknown slug gets status 401, not status 404',
  ])
})
