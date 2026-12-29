import assert from 'node:assert/strict'
import { before, describe, it, mock } from 'node:test'
import { BadRequestException, NotFoundException } from '@nestjs/common'
import { LineItemNotSoldError } from '@core/contracts/cart/cart'
import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { STORE_ASSORTMENT, createShopinProductCardForSlug } from '../generators'
import {
  CartService,
  ProductCollectionService,
  ProductSearchService,
  ProductService,
} from '../services'
import { nameMatchesFixtureTerm } from '../services/product-search.service'

const { categorySlug, productOutsideAssortment, productWithExcludedVariant } =
  STORE_ASSORTMENT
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

describe('mock store assortment', () => {
  describe('category listing', () => {
    const listing = (language: Language, slug: string = categorySlug) =>
      new ProductCollectionService(
        mockApi(language),
        languageOf(language)
      ).getProductCollection(slug, 1, 200)

    it('lists both fixture products first in the en-US store', async () => {
      const { productList, total } = await listing('en-US')
      assert.deepEqual(
        productList.slice(0, 2).map((p) => p.slug),
        [productOutsideAssortment, productWithExcludedVariant]
      )
      assert.equal(total, 102)
    })

    it('leaves out the product outside the de-DE store and counts its variants without the excluded one', async () => {
      const [en, de] = await Promise.all([listing('en-US'), listing('de-DE')])
      assert.ok(
        !de.productList.some((p) => p.slug === productOutsideAssortment)
      )
      assert.equal(de.total, 101)
      assert.equal(de.productList[0]?.slug, productWithExcludedVariant)
      assert.equal(
        de.productList[0]?.variantCount,
        (en.productList[1]?.variantCount ?? 0) - 1
      )
    })

    for (const slug of ['e2e-journeys', 'beauty-0', 'e2e-category-a']) {
      it(`lists "${slug}" the same in both stores`, async () => {
        const [en, de] = await Promise.all([
          listing('en-US', slug),
          listing('de-DE', slug),
        ])
        assert.equal(de.total, en.total)
        assert.deepEqual(
          de.productList.map((p) => p.slug),
          en.productList.map((p) => p.slug)
        )
      })
    }
  })

  describe('search', () => {
    const search = (language: Language, query: string) =>
      new ProductSearchService(
        mockApi(language),
        languageOf(language)
      ).searchProducts({ query, limit: 100 })

    it('finds the product by name in the en-US store only', async () => {
      const en = await search('en-US', 'steel bike')
      const de = await search('de-DE', 'steel bike')
      assert.equal(en.products[0]?.slug, productOutsideAssortment)
      assert.ok(!de.products.some((p) => p.slug === productOutsideAssortment))
      assert.equal(de.total, en.total - 1)
    })

    it('names no limit on how many results can be paged', async () => {
      const result = await search('en-US', 'shirt')
      assert.ok(result.total > 0)
      assert.equal(result.maxPageableResults, undefined)
    })

    for (const query of ['shirt', 'hemd', 'shi', 'hem', 'e', 'ma']) {
      it(`adds no fixture to the search for "${query}"`, async () => {
        for (const language of LANGUAGES) {
          const slugs = (await search(language, query)).products.map(
            (p) => p.slug
          )
          assert.ok(!slugs.includes(productOutsideAssortment))
          assert.ok(!slugs.includes(productWithExcludedVariant))
        }
      })
    }
  })

  describe('nameMatchesFixtureTerm', () => {
    for (const term of [
      'electronic steel bike',
      'Steel Bike',
      ' ste ',
      'bike',
      'ELE',
    ]) {
      it(`matches "${term}", which starts a word of the name`, () => {
        assert.equal(
          nameMatchesFixtureTerm('Electronic Steel Bike', term),
          true
        )
      })
    }

    for (const term of ['e', 'st', 'teel', 'ike', 'steel bikes', 'tronic']) {
      it(`does not match "${term}", which is short or inside a word`, () => {
        assert.equal(
          nameMatchesFixtureTerm('Electronic Steel Bike', term),
          false
        )
      })
    }
  })

  describe('product page', () => {
    const product = (language: Language, slug: string, variantId?: string) =>
      new ProductService(mockApi(language), languageOf(language)).getProduct(
        slug,
        variantId
      )

    it('is not found for the product outside the de-DE store', async () => {
      await assert.rejects(
        product('de-DE', productOutsideAssortment),
        NotFoundException
      )
      const { product: found } = await product(
        'en-US',
        productOutsideAssortment
      )
      assert.equal(found.name, 'Electronic Steel Bike')
    })

    it('drops the variant the de-DE store excludes', async () => {
      const ids = async (language: Language) =>
        (
          await product(language, productWithExcludedVariant, '2')
        ).product.variants?.map((v) => v.id) ?? []
      const [en, de] = await Promise.all([ids('en-US'), ids('de-DE')])
      assert.ok(en.includes(STORE_ASSORTMENT.excludedVariantId))
      assert.deepEqual(
        de,
        en.filter((id) => id !== STORE_ASSORTMENT.excludedVariantId)
      )
    })
  })

  describe('add to cart', () => {
    const addToCart = async (
      language: Language,
      slug: string,
      variantId: string
    ) => {
      const service = new CartService(
        languageOf(language),
        { setContext: mock.fn(), warn: mock.fn() } as never,
        { getOwner: async () => undefined } as never,
        mockApi(language)
      )
      const productId = createShopinProductCardForSlug(
        fakers[language],
        slug
      ).id
      const cart = await service.createCart()
      return service.addToCart(cart.id, productId, variantId)
    }

    it('refuses the product outside the de-DE store as no longer sold, a 400 on the cart route', async () => {
      await assert.rejects(
        addToCart('de-DE', productOutsideAssortment, '1'),
        (error: unknown) =>
          error instanceof LineItemNotSoldError &&
          error.cause instanceof BadRequestException
      )
      const cart = await addToCart('en-US', productOutsideAssortment, '1')
      assert.equal(cart.itemCount, 1)
    })

    it('refuses only the excluded variant in the de-DE store', async () => {
      await assert.rejects(
        addToCart('de-DE', productWithExcludedVariant, '2'),
        LineItemNotSoldError
      )
      const cart = await addToCart('de-DE', productWithExcludedVariant, '1')
      assert.equal(cart.itemCount, 1)
    })

    it('adds a product no selection names in the de-DE store', async () => {
      const cart = await addToCart('de-DE', 'e2e-regular-product', '1')
      assert.equal(cart.itemCount, 1)
    })
  })

  describe('sale status', () => {
    const saleStatus = (language: Language, slug: string, variantId: string) =>
      new ProductService(mockApi(language), languageOf(language)).getSaleStatus(
        [
          {
            productId: createShopinProductCardForSlug(fakers[language], slug)
              .id,
            variantId,
          },
        ]
      )

    it('reports the product outside the de-DE store as not sold', async () => {
      assert.deepEqual(
        await saleStatus('de-DE', productOutsideAssortment, '1'),
        [{ sold: false }]
      )
      assert.deepEqual(
        await saleStatus('en-US', productOutsideAssortment, '1'),
        [{ sold: true }]
      )
    })

    it('reports only the excluded variant as not sold in the de-DE store', async () => {
      assert.deepEqual(
        await saleStatus('de-DE', productWithExcludedVariant, '2'),
        [{ sold: false }]
      )
      assert.deepEqual(
        await saleStatus('de-DE', productWithExcludedVariant, '1'),
        [{ sold: true }]
      )
    })
  })
})
