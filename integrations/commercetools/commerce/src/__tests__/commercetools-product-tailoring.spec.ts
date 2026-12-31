import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { buildProductPath } from '@config/constants'
import { applyTailoring } from '../mappers/product-tailoring'
import { fetchPublishedTailorings } from '../helpers/fetch-tailorings'
import { descriptionToRichText } from '../helpers/description-to-rich-text'
import { fetchProjectionsByIds } from '../helpers/fetch-projections'
import type { ProductProjectionApiResponse } from '../schemas/product-projection'
import { ProductService } from '../services/product.service'
import { fakeStores, fakeStoresOf } from './fake-stores'
import {
  fakeTailoredSlugs,
  image,
  pending,
  tailoring,
  tailoringApi,
} from './fake-tailoring'

const price = {
  id: 'price-1',
  value: {
    type: 'centPrecision' as const,
    centAmount: 1999,
    currencyCode: 'EUR',
    fractionDigits: 2,
  },
}

function shirt(): ProductProjectionApiResponse {
  return {
    id: 'product-1',
    createdAt: '2020-01-01T00:00:00.000Z',
    name: { 'en-US': 'Shirt', 'de-DE': 'Hemd' },
    slug: { 'en-US': 'shirt', 'de-DE': 'hemd' },
    description: { 'en-US': 'A shirt', 'de-DE': 'Ein Hemd' },
    metaTitle: { 'en-US': 'Buy shirt' },
    metaDescription: { 'en-US': 'Comfy shirt' },
    masterVariant: {
      id: 1,
      sku: 'SKU-1',
      price,
      attributes: [{ name: 'color', value: 'blue' }],
      images: [image('shirt-1')],
    },
    variants: [{ id: 2, sku: 'SKU-2', images: [image('shirt-2')] }],
    categories: [{ typeId: 'category', id: 'category-1' }],
  }
}

describe('applyTailoring', () => {
  it('keeps the product as it is without tailoring', () => {
    const product = shirt()

    assert.equal(applyTailoring(product, undefined), product)
  })

  it('takes a tailored name over and keeps the original description', () => {
    const tailored = applyTailoring(shirt(), {
      name: { 'de-DE': 'Hemd Berlin' },
    })

    assert.deepEqual(tailored.name, {
      'en-US': 'Shirt',
      'de-DE': 'Hemd Berlin',
    })
    assert.deepEqual(tailored.description, shirt().description)
  })

  it('takes each tailored field over: description, slug and meta fields', () => {
    const tailored = applyTailoring(shirt(), {
      description: { 'en-US': 'A store shirt' },
      slug: { 'en-US': 'store-shirt' },
      metaTitle: { 'en-US': 'Buy the store shirt' },
      metaDescription: { 'en-US': 'The comfy store shirt' },
    })

    assert.partialDeepStrictEqual(tailored, {
      name: shirt().name,
      description: { 'en-US': 'A store shirt', 'de-DE': 'Ein Hemd' },
      slug: { 'en-US': 'store-shirt', 'de-DE': 'hemd' },
      metaTitle: { 'en-US': 'Buy the store shirt' },
      metaDescription: { 'en-US': 'The comfy store shirt' },
    })
  })

  it('takes a language over only where the tailoring sets it, not when empty', () => {
    const tailored = applyTailoring(shirt(), {
      name: { 'en-US': 'Store shirt', 'de-DE': ' ' },
      description: { 'en-US': '' },
    })

    assert.deepEqual(tailored.name, { 'en-US': 'Store shirt', 'de-DE': 'Hemd' })
    assert.deepEqual(tailored.description, shirt().description)
  })

  it('sets a field the product does not have', () => {
    const product = { ...shirt(), metaTitle: undefined }

    const tailored = applyTailoring(product, {
      metaTitle: { 'de-DE': 'Hemd kaufen' },
    })

    assert.deepEqual(tailored.metaTitle, { 'de-DE': 'Hemd kaufen' })
  })

  it("replaces a variant's images, matched by id, only when the tailoring sets some", () => {
    const tailored = applyTailoring(shirt(), {
      variants: [
        { id: 1, images: [image('store-shirt-1', 'Store shirt')] },
        { id: 2, images: [] },
      ],
    })

    assert.deepEqual(tailored.masterVariant.images, [
      image('store-shirt-1', 'Store shirt'),
    ])
    assert.deepEqual(tailored.variants?.[0]?.images, [image('shirt-2')])
  })

  it("matches a variant by sku when the tailoring names no id, and leaves the others' images", () => {
    const tailored = applyTailoring(shirt(), {
      variants: [{ sku: 'SKU-2', images: [image('store-shirt-2')] }],
    })

    assert.deepEqual(tailored.masterVariant.images, [image('shirt-1')])
    assert.deepEqual(tailored.variants?.[0]?.images, [image('store-shirt-2')])
  })

  it('leaves prices, attributes and categories as they are', () => {
    const tailored = applyTailoring(shirt(), {
      name: { 'en-US': 'Store shirt' },
      variants: [{ id: 1, images: [image('store-shirt-1')] }],
    })

    assert.deepEqual(tailored.masterVariant.price, price)
    assert.deepEqual(
      tailored.masterVariant.attributes,
      shirt().masterVariant.attributes
    )
    assert.deepEqual(tailored.categories, shirt().categories)
    assert.equal(tailored.createdAt, shirt().createdAt)
  })
})

describe('published tailoring of products', () => {
  afterEach(() => mock.restoreAll())

  it("is read in the store, published only, for the given products' ids", async () => {
    const api = tailoringApi()

    await fetchPublishedTailorings(api.api as never, 'eu-store', [
      'product-1',
      'product-2',
    ])

    assert.ok(
      calledWith(api.inStoreKeyWithStoreKeyValue, { storeKey: 'eu-store' })
    )
    assert.ok(
      calledWith(api.get, {
        queryArgs: {
          where:
            'published = true and product(id in ("product-1", "product-2"))',
          limit: 2,
        },
      })
    )
  })

  it("is each product's current data; an unpublished one is ignored", async () => {
    const api = tailoringApi({
      products: [
        [
          tailoring('t-1', 'product-1', { name: { 'de-DE': 'Hemd Berlin' } }),
          tailoring(
            't-2',
            'product-2',
            { name: { 'de-DE': 'Entwurf' } },
            false
          ),
        ],
      ],
    })

    const tailorings = await fetchPublishedTailorings(
      api.api as never,
      'eu-store',
      ['product-1', 'product-2']
    )

    assert.deepEqual(
      [...tailorings!.entries()],
      [['product-1', { name: { 'de-DE': 'Hemd Berlin' } }]]
    )
  })

  it('is not read for no products', async () => {
    const api = tailoringApi()

    assert.equal(
      (await fetchPublishedTailorings(api.api as never, 'eu-store', []))?.size,
      0
    )
    assert.equal(api.get.mock.callCount(), 0)
  })

  it('is undefined when the read fails, which is logged', async () => {
    // What the kit's markDegraded calls while metrics are on
    const degraded = mock.fn()
    Object.assign(globalThis, { [Symbol.for('shopin.markDegraded')]: degraded })
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const api = tailoringApi({ products: [new Error('down')] })

    const tailorings = await fetchPublishedTailorings(
      api.api as never,
      'eu-store',
      ['product-1']
    )

    assert.equal(tailorings, undefined)
    assert.ok(
      calledWith(
        warn,
        (context: { ctStoreKey?: string }) => context.ctStoreKey === 'eu-store',
        'Failed to read product tailoring in commercetools Store "eu-store".'
      )
    )
    assert.equal(degraded.mock.callCount(), 1)
  })
})

describe('projections by id for cards', () => {
  it("come with the store's published tailoring merged in", async () => {
    const api = tailoringApi({
      products: [
        [
          tailoring('t-1', 'product-1', {
            name: { 'de-DE': 'Hemd Berlin' },
            variants: [{ id: 1, images: [image('store-shirt-1')] }],
          }),
        ],
      ],
    })
    const plain = { ...shirt(), id: 'product-2' }
    const client = {
      productProjections: () => ({
        get: () => ({
          execute: async () => ({ body: { results: [shirt(), plain] } }),
        }),
      }),
      ...api.api,
    }

    const [tailored, original] = await fetchProjectionsByIds(
      client as never,
      ['product-1', 'product-2'],
      'de-DE',
      { priceCurrency: 'EUR', priceCountry: 'DE' },
      'eu-store'
    )

    assert.equal(tailored?.name['de-DE'], 'Hemd Berlin')
    assert.deepEqual(tailored?.masterVariant.images, [image('store-shirt-1')])
    assert.deepEqual(original, plain)
    assert.ok(
      calledWith(api.inStoreKeyWithStoreKeyValue, { storeKey: 'eu-store' })
    )
  })
})

describe('the product page', () => {
  afterEach(() => mock.restoreAll())

  type ProjectionsRequest = { queryArgs: { where: string } }

  /** A product service whose projections query answers each where predicate of `finds` with its product */
  function createService(
    finds: Record<string, ProductProjectionApiResponse>,
    api: ReturnType<typeof tailoringApi>,
    stores = fakeStores()
  ) {
    /** How many tailoring reads had started when each projections query answered */
    const tailoringReadsAtAnswer: number[] = []
    const get = mock.fn((request: ProjectionsRequest) => ({
      execute: async () => {
        await new Promise(setImmediate)
        tailoringReadsAtAnswer.push(api.get.mock.callCount())
        const found = finds[request.queryArgs.where]
        return { body: { results: found ? [found] : [] } }
      },
    }))
    const client = { productProjections: () => ({ get }), ...api.api }
    const slugs = fakeTailoredSlugs(client)
    const service = new ProductService(
      client as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      stores,
      slugs
    )
    const wheres = () =>
      get.mock.calls.map((call) => call.arguments[0].queryArgs.where)
    return { service, slugs, wheres, tailoringReadsAtAnswer }
  }

  const tailoredShirt = tailoring('t-1', 'product-1', {
    name: { 'de-DE': 'Hemd Berlin' },
    slug: { 'de-DE': 'hemd-berlin' },
    metaTitle: { 'de-DE': 'Hemd Berlin kaufen' },
    metaDescription: { 'de-DE': 'Das Berliner Hemd' },
    variants: [{ id: 1, images: [image('berlin-1')] }],
  })
  const renamed = tailoring('t-1', 'product-1', {
    slug: { 'de-DE': 'hemd-neu' },
  })

  it("shows the store's published tailoring: name, original description, images, slug and meta fields", async () => {
    const { service } = createService(
      { 'slug(de-DE="hemd")': shirt() },
      tailoringApi({ products: [[tailoredShirt]] })
    )

    const { product, breadcrumb, seo } = await service.getProduct('hemd')

    assert.partialDeepStrictEqual(product, {
      name: 'Hemd Berlin',
      description: descriptionToRichText('Ein Hemd'),
      slug: 'hemd-berlin',
      slugByLocale: { 'en-US': 'shirt', 'de-DE': 'hemd-berlin' },
      seoText: 'Das Berliner Hemd',
      gallery: {
        images: [{ src: image('berlin-1').url, alt: 'Hemd Berlin 1' }],
      },
    })
    assert.deepEqual(breadcrumb.at(-1), {
      label: 'Hemd Berlin',
      path: buildProductPath('hemd-berlin'),
    })
    assert.deepEqual(seo, {
      metaTitle: 'Hemd Berlin kaufen',
      metaDescription: 'Das Berliner Hemd',
    })
  })

  describe("each language's slug", () => {
    const bilingual = tailoring('t-1', 'product-1', {
      slug: { 'de-DE': 'hemd-berlin', 'en-US': 'berlin-shirt' },
    })

    it('is the tailored one for every language of the store', async () => {
      const sharedStore = fakeStoresOf({
        'en-US': 'eu-store',
        'de-DE': 'eu-store',
      })
      const { service } = createService(
        { 'slug(de-DE="hemd")': shirt() },
        tailoringApi({ products: [[bilingual]] }),
        sharedStore
      )

      const { product } = await service.getProduct('hemd')

      assert.deepEqual(product.slugByLocale, {
        'en-US': 'berlin-shirt',
        'de-DE': 'hemd-berlin',
      })
    })

    it('is the original one for a language of another store', async () => {
      const { service } = createService(
        { 'slug(de-DE="hemd")': shirt() },
        tailoringApi({ products: [[bilingual]] })
      )

      const { product } = await service.getProduct('hemd')

      assert.deepEqual(product.slugByLocale, {
        'en-US': 'shirt',
        'de-DE': 'hemd-berlin',
      })
    })
  })

  it('shows the original data without published tailoring', async () => {
    const { service } = createService(
      { 'slug(de-DE="hemd")': shirt() },
      tailoringApi({
        products: [
          [
            tailoring(
              't-1',
              'product-1',
              { name: { 'de-DE': 'Entwurf' } },
              false
            ),
          ],
        ],
      })
    )

    const { product } = await service.getProduct('hemd')

    assert.partialDeepStrictEqual(product, {
      name: 'Hemd',
      slug: 'hemd',
      gallery: { images: [{ src: image('shirt-1').url, alt: 'Hemd 1' }] },
    })
  })

  it('opens by a tailored slug the store has, reading the product and its tailoring by id together', async () => {
    const api = tailoringApi({
      index: [[tailoredShirt]],
      products: [[tailoredShirt]],
    })
    const { service, wheres, tailoringReadsAtAnswer } = createService(
      { 'id="product-1"': shirt() },
      api
    )

    const { product } = await service.getProduct('hemd-berlin')

    assert.deepEqual(wheres(), ['slug(de-DE="hemd-berlin")', 'id="product-1"'])
    // index read, then the tailoring read started before the projection answered
    assert.equal(tailoringReadsAtAnswer[1], 2)
    assert.equal(product.name, 'Hemd Berlin')
  })

  it('is not found by a slug the index still has but the published tailoring no longer does', async () => {
    const { service } = createService(
      { 'id="product-1"': shirt() },
      tailoringApi({ index: [[tailoredShirt]], products: [[renamed]] })
    )

    await assert.rejects(service.getProduct('hemd-berlin'), {
      message: 'Product not found for slug: hemd-berlin',
    })
  })

  it("opens a tailored slug from the index with the original data when the product's tailoring cannot be read", async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const { service } = createService(
      { 'id="product-1"': shirt() },
      tailoringApi({
        index: [[tailoredShirt]],
        products: [new Error('down')],
      })
    )

    const { product } = await service.getProduct('hemd-berlin')

    assert.equal(product.id, 'product-1')
    assert.equal(product.name, 'Hemd')
    assert.equal(product.slug, 'hemd')
    assert.equal(warn.mock.callCount(), 1)
    warn.mock.restore()
  })

  /** Another product whose original German slug is `hemd-berlin`, the tailored slug of product-1 */
  const namesake = () => ({
    ...shirt(),
    id: 'product-2',
    name: { 'de-DE': 'Anderes Hemd' },
    slug: { 'de-DE': 'hemd-berlin' },
  })

  it("opens the tailored product, not another product's original slug, once the store's index is built", async () => {
    const { service, slugs, wheres } = createService(
      {
        'slug(de-DE="hemd-berlin")': namesake(),
        'id="product-1"': shirt(),
      },
      tailoringApi({
        index: [[tailoredShirt]],
        products: [[tailoredShirt]],
      })
    )
    await slugs.productId('eu-store', 'de-DE', 'hemd-berlin')

    const { product } = await service.getProduct('hemd-berlin')

    assert.equal(product.id, 'product-1')
    assert.equal(product.name, 'Hemd Berlin')
    assert.deepEqual(wheres(), ['slug(de-DE="hemd-berlin")', 'id="product-1"'])
  })

  it("opens the original slug's product without waiting for the store's index, which it starts reading", async () => {
    const api = tailoringApi({ index: [pending()] })
    const { service, wheres } = createService(
      { 'slug(de-DE="hemd-berlin")': namesake() },
      api
    )

    const { product } = await service.getProduct('hemd-berlin')

    assert.equal(product.id, 'product-2')
    assert.deepEqual(wheres(), ['slug(de-DE="hemd-berlin")'])
    assert.equal(api.indexReads(), 1)
    assert.equal(api.productReads(), 1)
  })

  it('opens the tailored product on the next request once the index started by an original slug is read', async () => {
    const { service } = createService(
      {
        'slug(de-DE="hemd-berlin")': namesake(),
        'id="product-1"': shirt(),
      },
      tailoringApi({
        index: [[tailoredShirt]],
        products: [[], [tailoredShirt]],
      })
    )

    assert.equal(
      (await service.getProduct('hemd-berlin')).product.id,
      'product-2'
    )
    await new Promise(setImmediate)

    const { product } = await service.getProduct('hemd-berlin')
    assert.equal(product.id, 'product-1')
    assert.equal(product.name, 'Hemd Berlin')
  })

  it("keeps the original slug's product when the index's product no longer has that tailored slug", async () => {
    const { service, slugs } = createService(
      {
        'slug(de-DE="hemd-berlin")': namesake(),
        'id="product-1"': shirt(),
      },
      tailoringApi({ index: [[tailoredShirt]], products: [[renamed], []] })
    )
    await slugs.productId('eu-store', 'de-DE', 'hemd-berlin')

    const { product } = await service.getProduct('hemd-berlin')

    assert.equal(product.id, 'product-2')
  })

  it("is not found for a slug neither the product nor the store's tailoring has", async () => {
    const { service } = createService(
      {},
      tailoringApi({ index: [[tailoredShirt]] })
    )

    await assert.rejects(service.getProduct('jacke'), {
      message: 'Product not found for slug: jacke',
    })
  })
})
