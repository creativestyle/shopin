import { BadRequestException, NotFoundException } from '@nestjs/common'
import { STORE_ASSORTMENT } from '../generators/shopin-store-assortment'
import type { ProductCardWithAttributes } from '../generators/shopin-product-cards'
import {
  CartService,
  ProductCollectionService,
  ProductSearchService,
  ProductService,
} from '../services'
import { nameMatchesFixtureTerm } from '../services/product-search.service'

// faker is ESM-only, so the generators are replaced by plain stand-ins
const FIXTURE_NAMES: Record<string, string> = {
  [STORE_ASSORTMENT.productOutsideAssortment]: 'Electronic Steel Bike',
  [STORE_ASSORTMENT.productWithExcludedVariant]: 'Ergonomic Marble Pizza',
}
const VARIANT_IDS = ['1', '2', '3']

const card = (slug: string, name = slug): ProductCardWithAttributes => ({
  id: `id-${slug}`,
  slug,
  name,
  image: { src: '/images/product-image.png', alt: name },
  attributes: { color: 'Red', size: 'M', material: 'Wool', brand: 'Nike' },
})

jest.mock('../generators/shopin-product-cards', () => ({
  ...jest.requireActual('../generators/shopin-product-cards'),
  createShopinProductCardList: (_faker: unknown, count: number) =>
    Array.from({ length: count }, (_, i) => card(`generated-${i}`)),
  createShopinProductCardForSlug: (_faker: unknown, slug: string) =>
    card(slug, FIXTURE_NAMES[slug]),
  withShopinVariantSummary: (
    _faker: unknown,
    cards: ProductCardWithAttributes[],
    keep?: (slug: string, variantId: string) => boolean
  ) =>
    cards.map((c) => ({
      ...c,
      variantCount: VARIANT_IDS.filter((id) => !keep || keep(c.slug, id))
        .length,
    })),
}))
jest.mock('../generators/shopin-product-details', () => ({
  ...jest.requireActual('../generators/shopin-product-details'),
  createShopinProductDetails: () => ({
    id: 'product',
    slug: 'product',
    name: 'Product',
    description: '',
    gallery: { images: [] },
    variants: VARIANT_IDS.map((id) => ({ id, attributes: [] })),
  }),
}))
jest.mock('../generators/shopin-category-tree', () => ({
  generateMockCategoryTree: () => ({
    categoryTree: [],
    currentCategoryId: 'c',
  }),
}))

const faker = {
  seed: () => undefined,
  number: { int: ({ min }: { min: number }) => min },
  commerce: {
    department: () => 'Beauty',
    productAdjective: () => 'Sleek',
    product: () => 'Chair',
  },
  helpers: { slugify: (text: string) => text.replace(/\s+/g, '-') },
}
const mockApi = { getFaker: () => faker } as never
const languageOf = (language: string) =>
  ({ getCurrentLanguage: () => language }) as never

const { productOutsideAssortment, productWithExcludedVariant } =
  STORE_ASSORTMENT

describe('mock store assortment', () => {
  describe('category listing', () => {
    const listing = (language: string) =>
      new ProductCollectionService(
        mockApi,
        languageOf(language)
      ).getProductCollection(STORE_ASSORTMENT.categorySlug, 1, 200)

    it('lists both fixture products in the en-US store', async () => {
      const { productList, total } = await listing('en-US')
      expect(productList.slice(0, 2).map((p) => p.slug)).toEqual([
        productOutsideAssortment,
        productWithExcludedVariant,
      ])
      expect(total).toBe(102)
    })

    it('leaves out the product outside the de-DE store and counts its variants without the excluded one', async () => {
      const { productList, total } = await listing('de-DE')
      expect(productList.map((p) => p.slug)).not.toContain(
        productOutsideAssortment
      )
      expect(productList[0]).toMatchObject({
        slug: productWithExcludedVariant,
        variantCount: VARIANT_IDS.length - 1,
      })
      expect(total).toBe(101)
    })

    it('lists another category the same in both stores', async () => {
      const service = (language: string) =>
        new ProductCollectionService(
          mockApi,
          languageOf(language)
        ).getProductCollection('e2e-journeys')
      const [en, de] = await Promise.all([service('en-US'), service('de-DE')])
      expect(de.total).toBe(en.total)
      expect(de.productList.map((p) => p.slug)).toEqual(
        en.productList.map((p) => p.slug)
      )
    })
  })

  describe('search', () => {
    const search = (language: string, query: string) =>
      new ProductSearchService(mockApi, languageOf(language)).searchProducts({
        query,
        limit: 100,
      })

    it('finds the product by name in the en-US store only', async () => {
      const en = await search('en-US', 'steel bike')
      const de = await search('de-DE', 'steel bike')
      expect(en.products[0]?.slug).toBe(productOutsideAssortment)
      expect(de.products.map((p) => p.slug)).not.toContain(
        productOutsideAssortment
      )
      expect(de.total).toBe(en.total - 1)
    })

    it.each(['shirt', 'hemd', 'shi', 'hem', 'st', 'e', 'teel'])(
      'adds no fixture to the search for "%s"',
      async (query) => {
        const slugs = (await search('en-US', query)).products.map((p) => p.slug)
        expect(slugs).not.toContain(productOutsideAssortment)
        expect(slugs).not.toContain(productWithExcludedVariant)
      }
    )
  })

  describe('nameMatchesFixtureTerm', () => {
    it.each(['electronic steel bike', 'Steel Bike', ' ste ', 'bike', 'ELE'])(
      'matches "%s", which starts a word of the name',
      (term) => {
        expect(nameMatchesFixtureTerm('Electronic Steel Bike', term)).toBe(true)
      }
    )

    it.each(['e', 'st', 'teel', 'ike', 'steel bikes', 'tronic'])(
      'does not match "%s", which is short or inside a word',
      (term) => {
        expect(nameMatchesFixtureTerm('Electronic Steel Bike', term)).toBe(
          false
        )
      }
    )
  })

  describe('product page', () => {
    const product = (language: string, slug: string, variantId?: string) =>
      new ProductService(mockApi, languageOf(language)).getProduct(
        slug,
        variantId
      )

    it('is not found for the product outside the de-DE store', async () => {
      await expect(
        product('de-DE', productOutsideAssortment)
      ).rejects.toBeInstanceOf(NotFoundException)
      await expect(
        product('en-US', productOutsideAssortment)
      ).resolves.toBeDefined()
    })

    it('drops the variant the de-DE store excludes', async () => {
      const ids = async (language: string) =>
        (
          await product(language, productWithExcludedVariant)
        ).product.variants?.map((v) => v.id)
      expect(await ids('de-DE')).toEqual(['1', '3'])
      expect(await ids('en-US')).toEqual(VARIANT_IDS)
    })
  })

  describe('add to cart', () => {
    const addToCart = async (
      language: string,
      slug: string,
      variantId?: string
    ) => {
      const service = new CartService(
        languageOf(language),
        { setContext: jest.fn(), warn: jest.fn() } as never,
        { getOwner: async () => undefined } as never,
        mockApi
      )
      const cart = await service.createCart()
      return service.addToCart(cart.id, `id-${slug}`, variantId)
    }

    it('refuses the product outside the de-DE store with a 400', async () => {
      await expect(
        addToCart('de-DE', productOutsideAssortment, '1')
      ).rejects.toBeInstanceOf(BadRequestException)
      await expect(
        addToCart('en-US', productOutsideAssortment, '1')
      ).resolves.toMatchObject({ itemCount: 1 })
    })

    it('refuses only the excluded variant in the de-DE store', async () => {
      await expect(
        addToCart('de-DE', productWithExcludedVariant, '2')
      ).rejects.toBeInstanceOf(BadRequestException)
      await expect(
        addToCart('de-DE', productWithExcludedVariant, '1')
      ).resolves.toMatchObject({ itemCount: 1 })
    })

    it('adds any other product in the de-DE store', async () => {
      await expect(
        addToCart('de-DE', 'generated-0', '1')
      ).resolves.toMatchObject({ itemCount: 1 })
    })
  })
})
