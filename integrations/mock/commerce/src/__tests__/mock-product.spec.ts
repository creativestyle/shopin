import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import { ProductService } from '../services'
import {
  createShopinProductDetails,
  DISCONTINUED_PRODUCT_ID,
  LIMITED_STOCK_PRODUCT_ID,
  PRODUCT_MEDIA,
} from '../generators'
import { generateSeed } from '../helpers/generateSeed'
import { enUsMockApi } from './create-cart-service'

const createService = () =>
  new ProductService(enUsMockApi, {
    getCurrentLanguage: () => 'en-US',
  } as never)

describe('mock ProductService', () => {
  for (const slug of ['zzz-no-such-product', 'ZZZ', 'pizzza-oven']) {
    it(`finds no product for the unknown slug "${slug}"`, async () => {
      await assert.rejects(createService().getProduct(slug), NotFoundException)
    })
  }

  for (const slug of ['e2e-discounted-product', 'e2e-regular-product']) {
    it(`generates a product for "${slug}", under that slug`, async () => {
      const found = await createService().getProduct(slug)
      assert.equal(found.product.slug, slug)
      assert.equal(found.breadcrumb.at(-1)?.path, `/p/${slug}`)
    })
  }
})

describe('mock product gallery', () => {
  it('shows an image, the 360° view and another image for the media fixture', async () => {
    const { product } = await createService().getProduct(PRODUCT_MEDIA.product)
    const [first, spin, last, ...rest] = product.gallery.media
    assert.deepEqual(
      [first?.type, spin?.type, last?.type, rest.length],
      ['image', 'spin', 'image', 0]
    )
    assert.equal(spin?.type === 'spin' && spin.frames.length, 24)
    assert.equal(spin?.alt, product.name)
  })

  it('keeps the id the mock CMS links more media to', async () => {
    const { product } = await createService().getProduct(PRODUCT_MEDIA.product)
    assert.equal(product.id, '0971dc4d-5b6f-4f71-a60b-38ee1a29d3fd')
  })

  it('shows only images for any other product', async () => {
    const { product } = await createService().getProduct('e2e-regular-product')
    assert.ok(product.gallery.media.length > 0)
    assert.ok(product.gallery.media.every(({ type }) => type === 'image'))
  })
})

describe('mock product details', () => {
  const details = async (
    variantId?: string,
    keep?: (variantId: string) => boolean
  ) => {
    const { faker } = await import('@faker-js/faker')
    faker.seed(generateSeed('e2e-regular-product'))
    return createShopinProductDetails(faker, variantId, keep)
  }

  it('shows the first variant when none is asked for', async () => {
    const product = await details()
    assert.equal(product.variantId, product.variants?.[0]?.id)
  })

  it('shows the variant asked for when the product has it', async () => {
    const asked = (await details()).variants?.at(-1)?.id
    assert.equal((await details(asked)).variantId, asked)
  })

  it('shows the first variant for an unknown variant id', async () => {
    const product = await details('no-such-variant')
    assert.equal(product.variantId, product.variants?.[0]?.id)
  })

  it('skips a first variant the store does not sell', async () => {
    const [first, second] = (await details()).variants ?? []
    assert.ok(first && second)
    const product = await details(undefined, (id) => id !== first.id)
    assert.equal(product.variantId, second.id)
  })
})

describe('mock ProductService.getSaleStatus', () => {
  it('tells each variant apart, in the order asked', async () => {
    const statuses = await createService().getSaleStatus([
      { productId: 'p-1', variantId: '3' },
      { productId: DISCONTINUED_PRODUCT_ID, variantId: '1' },
      { productId: LIMITED_STOCK_PRODUCT_ID, variantId: '1' },
      { productId: LIMITED_STOCK_PRODUCT_ID, variantId: '2' },
      { productId: LIMITED_STOCK_PRODUCT_ID, variantId: '9' },
      { productId: 'zzz-no-such-product' },
    ])

    assert.deepEqual(statuses, [
      { sold: true },
      { sold: false },
      { sold: true, availableQuantity: 5 },
      { sold: true, availableQuantity: 0 },
      { sold: false },
      { sold: false },
    ])
  })

  it('takes the master variant when the line names none', async () => {
    assert.deepEqual(
      await createService().getSaleStatus([
        { productId: LIMITED_STOCK_PRODUCT_ID },
      ]),
      [{ sold: true, availableQuantity: 5 }]
    )
  })
})
