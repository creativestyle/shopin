import assert from 'node:assert/strict'
import { before, describe, it, mock } from 'node:test'
import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import type { RichTextDocumentNode } from '@core/contracts/content/rich-text-document'
import {
  STORE_PRODUCT_DATA,
  createShopinProductCardForSlug,
} from '../generators'
import {
  CartService,
  ProductCollectionService,
  ProductService,
} from '../services'

const { categorySlug, tailoredProduct, storePricedProduct } = STORE_PRODUCT_DATA
const LANGUAGES = ['en-US', 'de-DE'] as const
type Language = (typeof LANGUAGES)[number]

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

const product = (language: Language, slug: string) =>
  new ProductService(mockApi(language), languageOf(language)).getProduct(slug)

const listing = (language: Language) =>
  new ProductCollectionService(
    mockApi(language),
    languageOf(language)
  ).getProductCollection(categorySlug, 1, 200)

const textOf = (node: RichTextDocumentNode): string =>
  node.value ?? (node.content ?? []).map(textOf).join('')

const TAILORED_NAME = 'Commuter Bike US Edition'

describe('mock store product data', () => {
  describe('tailoring', () => {
    it('shows the en-US tailoring on the product page', async () => {
      const {
        product: found,
        seo,
        breadcrumb,
      } = await product('en-US', tailoredProduct)
      assert.equal(found.name, TAILORED_NAME)
      assert.match(textOf(found.description), /^The US store edition/)
      assert.deepEqual(
        found.gallery.media.map((i) => i.type === 'image' && i.src),
        ['/images/placeholder.svg']
      )
      assert.equal(
        seo?.metaTitle,
        'Commuter Bike US Edition, only in the US store'
      )
      assert.equal(breadcrumb.at(-1)?.label, TAILORED_NAME)
    })

    it('shows the product own data in the de-DE store', async () => {
      const { product: found, seo } = await product('de-DE', tailoredProduct)
      assert.notEqual(found.name, TAILORED_NAME)
      assert.doesNotMatch(textOf(found.description), /US store/)
      assert.ok(
        found.gallery.media.every(
          (i) => i.type === 'image' && i.src !== '/images/placeholder.svg'
        )
      )
      assert.equal(seo, undefined)
    })

    it('tailors the en-US card only', async () => {
      const [en, de] = await Promise.all([listing('en-US'), listing('de-DE')])
      assert.equal(en.productList[0]?.name, TAILORED_NAME)
      assert.equal(en.productList[0]?.image.src, '/images/placeholder.svg')
      assert.equal(de.productList[0]?.slug, tailoredProduct)
      assert.notEqual(de.productList[0]?.name, TAILORED_NAME)
    })
  })

  describe('store prices', () => {
    const PRICES: Record<Language, { cents: number; currency: string }> = {
      'en-US': { cents: 12900, currency: 'USD' },
      'de-DE': { cents: 9900, currency: 'EUR' },
    }

    for (const language of LANGUAGES) {
      const { cents, currency } = PRICES[language]

      it(`prices the product page and card in the ${language} store`, async () => {
        const { product: found } = await product(language, storePricedProduct)
        assert.deepEqual(found.price, {
          regularPriceInCents: cents,
          fractionDigits: 2,
          currency,
        })
        assert.ok(!found.badges?.some((b) => b.text.startsWith('-')))
        const card = (await listing(language)).productList.find(
          (p) => p.slug === storePricedProduct
        )
        assert.equal(card?.price?.regularPriceInCents, cents)
        assert.equal(card?.price?.discountedPriceInCents, undefined)
      })

      it(`prices the cart line in the ${language} store`, async () => {
        const service = new CartService(
          languageOf(language),
          { setContext: mock.fn(), warn: mock.fn() } as never,
          { getOwner: async () => undefined } as never,
          mockApi(language)
        )
        const cart = await service.createCart()
        const priced = createShopinProductCardForSlug(
          fakers[language],
          storePricedProduct
        ).id
        const other = createShopinProductCardForSlug(
          fakers[language],
          tailoredProduct
        ).id
        await service.addToCart(cart.id, priced, '1')
        const { lineItems } = await service.addToCart(cart.id, other, '1')
        assert.deepEqual(
          lineItems.map((l) => [l.price.regularPriceInCents, l.price.currency]),
          [
            [cents, currency],
            [1000, currency],
          ]
        )
      })
    }
  })
})
