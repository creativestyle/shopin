import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { CURRENCY_PRICES } from '../generators'
import { ProductCollectionService, ProductService } from '../services'

const { categorySlug, lamp, chair, desk } = CURRENCY_PRICES
type Language = 'en-US' | 'de-DE'

// The mock's own faker per language, as MockApi picks it
let fakers: Record<Language, Faker>
before(async () => {
  const { faker, fakerDE } = await import('@faker-js/faker')
  fakers = { 'en-US': faker, 'de-DE': fakerDE }
})

const mockApi = (language: Language) =>
  ({ getFaker: () => fakers[language] }) as never
const languageOf = (language: Language) =>
  ({ getCurrentLanguage: () => language }) as never

const product = async (language: Language, slug: string) =>
  (
    await new ProductService(
      mockApi(language),
      languageOf(language)
    ).getProduct(slug)
  ).product

const listing = (language: Language) =>
  new ProductCollectionService(
    mockApi(language),
    languageOf(language)
  ).getProductCollection(categorySlug, 1, 100)

const shown = (price?: {
  regularPriceInCents: number
  discountedPriceInCents?: number
}) => price && (price.discountedPriceInCents ?? price.regularPriceInCents)

describe('mock currency prices', () => {
  for (const [language, currency] of [
    ['en-US', 'USD'],
    ['de-DE', 'EUR'],
  ] as const) {
    it(`lists its products by default in neither ${currency} price order`, async () => {
      const { productList } = await listing(language)
      assert.deepEqual(
        productList.map((card) => card.slug),
        [chair, lamp, desk]
      )
      const prices = productList.map((card) => shown(card.price) ?? 0)
      const sorted = [...prices].sort((a, b) => a - b)
      assert.notDeepEqual(prices, sorted)
      assert.notDeepEqual(prices, [...sorted].reverse())
    })

    it(`ranges in ${currency} with its decimal places`, async () => {
      const { priceRange } = await listing(language)
      assert.equal(priceRange?.currency, currency)
      assert.equal(priceRange?.fractionDigits, 2)
    })
  }

  for (const [language, discounted, badge, plain] of [
    ['en-US', chair, '-20%', desk],
    ['de-DE', desk, '-68%', chair],
  ] as const) {
    it(`gives the product discounted in ${language}'s currency its discount badge, and no other product one`, async () => {
      const onSale = await product(language, discounted)
      assert.notEqual(onSale.price?.discountedPriceInCents, undefined)
      assert.deepEqual(
        onSale.badges?.filter((b) => b.text.startsWith('-')),
        [{ variant: 'red', text: badge }]
      )
      for (const slug of [plain, lamp]) {
        const full = await product(language, slug)
        assert.equal(full.price?.discountedPriceInCents, undefined)
        assert.ok(!full.badges?.some((b) => b.text.startsWith('-')), slug)
      }
    })
  }
})
