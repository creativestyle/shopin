import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { NotFoundException } from '@nestjs/common'
import type { ConfigService } from '@nestjs/config'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import { galleryImages } from '@core/contracts/product/product-gallery'
import { buildProductPath, type SupportedLocale } from '@config/constants'
import { ServerClientService } from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'
import { TailoredSlugs } from '../config/tailored-slugs'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductService } from '../services/product.service'
import { descriptionToRichText as richText } from '../helpers/description-to-rich-text'
import {
  FAKE_ENV,
  FAKE_STORES,
  fakeCommercetoolsFetch,
} from './support/fake-commercetools'

// Tailoring through the services over the fake API: see its seeded tailorings
globalThis.fetch = fakeCommercetoolsFetch
const config = {
  get: (key: string) => FAKE_ENV[key],
  getOrThrow: (key: string) => FAKE_ENV[key],
} as ConfigService
const server = new ServerClientService(config)
const client = server.getClient()
const stores = new CommercetoolsStores({}, config, server)
const tailoredSlugs = new TailoredSlugs(server)
const attributes = new FilterableAttributesCacheService(client)
const languageOf = (language: SupportedLocale): LanguageProvider => ({
  getCurrentLanguage: () => language,
})

const productService = (language: SupportedLocale) =>
  new ProductService(client, languageOf(language), stores, tailoredSlugs)
const collectionService = (language: SupportedLocale) =>
  new ProductCollectionService(client, languageOf(language), attributes, stores)
const searchService = (language: SupportedLocale) =>
  new ProductSearchService(client, languageOf(language), attributes, stores)

const imageUrl = (name: string) =>
  `https://images.fake.commercetools.test/${name}.png`
const card = (cards: ProductCardResponse[], id: string) => {
  const found = cards.find((c) => c.id === id)
  assert.ok(found, `no card for ${id}`)
  return found
}

/** Every card list a shopper sees: the category listing, the search popup and the search results page */
async function cardLists(
  language: SupportedLocale,
  category: string,
  query: string
) {
  const [listing, popup, results] = await Promise.all([
    collectionService(language).getProductCollection(category),
    searchService(language).searchProducts({ query }),
    searchService(language).searchProducts({ query, faceted: true }),
  ])
  return {
    'listing': listing.productList,
    'search popup': popup.products,
    'search results': results.products,
  }
}

describe('product tailoring in a store with a published tailoring (en-US)', () => {
  const service = productService('en-US')

  it('shows the tailored name, slug, images and meta on the product page, with the original description', async () => {
    const { product, breadcrumb, seo } = await service.getProduct('shirt-2')

    assert.equal(product.id, 'prod-2')
    assert.equal(product.name, 'Tailored Shirt 2')
    assert.equal(product.slug, 'tailored-shirt-2')
    assert.deepEqual(product.description, richText('Shirt 2 description'))
    assert.deepEqual(galleryImages(product.gallery.media), [
      { src: imageUrl('tailored-shirt-2'), alt: 'Tailored Shirt 2 front' },
      { src: imageUrl('tailored-shirt-2-back'), alt: 'Tailored Shirt 2 2' },
    ])
    assert.deepEqual(seo, {
      metaTitle: 'Tailored Shirt 2 title',
      metaDescription: 'Tailored Shirt 2 meta description',
    })
    assert.equal(product.seoText, 'Tailored Shirt 2 meta description')
    assert.deepEqual(breadcrumb.at(-1), {
      label: 'Tailored Shirt 2',
      path: buildProductPath('tailored-shirt-2'),
    })
    assert.deepEqual(product.slugByLocale, {
      'en-US': 'tailored-shirt-2',
      'de-DE': 'hemd-2',
    })
    assert.equal(product.price?.regularPriceInCents, 2000, 'prices stay')
  })

  it('opens the same product page by the tailored slug', async () => {
    assert.deepEqual(
      await service.getProduct('tailored-shirt-2'),
      await service.getProduct('shirt-2')
    )
  })

  it('shows the published, not the staged, tailoring', async () => {
    const { product } = await service.getProduct('shirt-2')

    assert.equal(product.name, 'Tailored Shirt 2')
  })

  it('shows a tailored description with the original name, slug, images and meta', async () => {
    const { product, seo } = await service.getProduct('shirt-1')

    assert.deepEqual(
      product.description,
      richText('Tailored Shirt 1 description')
    )
    assert.equal(product.name, 'Shirt 1')
    assert.equal(product.slug, 'shirt-1')
    assert.deepEqual(galleryImages(product.gallery.media), [
      { src: imageUrl('shirt-1'), alt: 'Shirt 1 1' },
    ])
    assert.deepEqual(seo, {
      metaTitle: 'Shirt 1 title',
      metaDescription: 'Shirt 1 meta description',
    })
  })

  it('leaves a product without tailoring as it is', async () => {
    const { product, seo } = await service.getProduct('shirt-3')

    assert.equal(product.name, 'Shirt 3')
    assert.equal(product.slug, 'shirt-3')
    assert.deepEqual(galleryImages(product.gallery.media), [
      { src: imageUrl('shirt-3'), alt: 'Shirt 3 1' },
    ])
    assert.deepEqual(seo, {
      metaTitle: 'Shirt 3 title',
      metaDescription: 'Shirt 3 meta description',
    })
  })

  it('shows the tailored name, slug and image on the listing and search cards', async () => {
    for (const [where, cards] of Object.entries(
      await cardLists('en-US', 'shirts', 'shirt')
    )) {
      const tailored = card(cards, 'prod-2')
      assert.equal(tailored.name, 'Tailored Shirt 2', where)
      assert.equal(tailored.slug, 'tailored-shirt-2', where)
      assert.deepEqual(
        tailored.image,
        { src: imageUrl('tailored-shirt-2'), alt: 'Tailored Shirt 2 front' },
        where
      )
      const original = card(cards, 'prod-3')
      assert.equal(original.name, 'Shirt 3', where)
      assert.equal(original.slug, 'shirt-3', where)
    }
  })
})

describe('product tailoring in another store (de-DE)', () => {
  const service = productService('de-DE')

  it('shows the original data of a product tailored in another store', async () => {
    const { product, seo } = await service.getProduct('hemd-2')

    assert.equal(product.name, 'Hemd 2')
    assert.equal(product.slug, 'hemd-2')
    assert.deepEqual(product.description, richText('Hemd 2 Beschreibung'))
    assert.deepEqual(galleryImages(product.gallery.media), [
      { src: imageUrl('shirt-2'), alt: 'Hemd 2 1' },
    ])
    assert.deepEqual(seo, {
      metaTitle: 'Hemd 2 Titel',
      metaDescription: 'Hemd 2 Meta-Beschreibung',
    })
  })

  it("does not open a product by another store's tailored slug", async () => {
    await assert.rejects(
      service.getProduct('tailored-shirt-2'),
      NotFoundException
    )
  })

  it('never returns an unpublished tailoring on the product page', async () => {
    const { product, seo } = await service.getProduct('hemd-1')

    assert.equal(product.name, 'Hemd 1')
    assert.equal(product.slug, 'hemd-1')
    assert.deepEqual(product.description, richText('Hemd 1 Beschreibung'))
    assert.deepEqual(galleryImages(product.gallery.media), [
      { src: imageUrl('shirt-1'), alt: 'Hemd 1 1' },
    ])
    assert.deepEqual(seo, {
      metaTitle: 'Hemd 1 Titel',
      metaDescription: 'Hemd 1 Meta-Beschreibung',
    })
    await assert.rejects(
      service.getProduct('unveroeffentlichtes-hemd-1'),
      NotFoundException
    )
  })

  it('shows the original data on the listing and search cards', async () => {
    for (const [where, cards] of Object.entries(
      await cardLists('de-DE', 'hemden', 'hemd')
    )) {
      for (const n of [1, 2]) {
        const { name, slug, image } = card(cards, `prod-${n}`)
        assert.deepEqual(
          { name, slug, src: image.src },
          { name: `Hemd ${n}`, slug: `hemd-${n}`, src: imageUrl(`shirt-${n}`) },
          where
        )
      }
    }
  })
})

describe('the fake answers product tailoring queries as the API does', () => {
  const tailorings = (
    storeKey: string,
    queryArgs: Record<string, string | number | boolean>
  ) =>
    client
      .inStoreKeyWithStoreKeyValue({ storeKey })
      .productTailoring()
      .get({ queryArgs })
      .execute()
      .then(({ body }) => body.results.map((t) => t.id))

  it("lists a store's tailorings only, published or not as asked", async () => {
    const de = FAKE_STORES['de-DE']

    assert.deepEqual(await tailorings(de, {}), ['tailoring-de-1'])
    assert.deepEqual(await tailorings(de, { where: 'published = true' }), [])
    assert.deepEqual(
      await tailorings(FAKE_STORES['en-US'], {
        where: 'published = true and product(id in ("prod-2", "prod-3"))',
      }),
      ['tailoring-us-2']
    )
  })

  it('pages by id', async () => {
    const us = FAKE_STORES['en-US']
    const page = (after: string) =>
      tailorings(us, {
        where: `published = true and id > "${after}"`,
        sort: 'id asc',
        limit: 500,
        withTotal: false,
      })

    assert.deepEqual(await page(''), ['tailoring-us-1', 'tailoring-us-2'])
    assert.deepEqual(await page('tailoring-us-1'), ['tailoring-us-2'])
    assert.deepEqual(await page('tailoring-us-2'), [])
  })

  it('refuses a predicate on tailored values, as the API does', async () => {
    await assert.rejects(
      tailorings(FAKE_STORES['en-US'], {
        where: 'current(slug(en-US="tailored-shirt-2"))',
      }),
      (error: { statusCode?: number }) => error.statusCode === 400
    )
  })
})
