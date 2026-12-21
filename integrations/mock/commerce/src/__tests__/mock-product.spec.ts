import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import { ProductService } from '../services'
import {
  createShopinProductDetails,
  DISCONTINUED_PRODUCT_ID,
  LIMITED_STOCK_PRODUCT_ID,
} from '../generators'
import { generateSeed } from '../helpers/generateSeed'
import { enUsMockApi } from './create-cart-service'

// faker is ESM-only, so the stub stops the service where it would start generating a product
function createService() {
  const mockApi = {
    getFaker: () => {
      throw new Error('generates a product')
    },
  }
  return new ProductService(
    mockApi as never,
    {
      getCurrentLanguage: () => 'en-US',
    } as never
  )
}

describe('mock ProductService', () => {
  for (const slug of ['zzz-no-such-product', 'ZZZ']) {
    it(`finds no product for the reserved slug "${slug}"`, async () => {
      await assert.rejects(createService().getProduct(slug), NotFoundException)
    })
  }

  for (const slug of ['pizzza-oven', 'e2e-regular-product']) {
    it(`generates a product for "${slug}", which does not start with the reserved prefix`, async () => {
      await assert.rejects(createService().getProduct(slug), {
        message: 'generates a product',
      })
    })
  }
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
  // With faker: a product id is checked against the stock fixtures, which are named by slug
  const createService = () =>
    new ProductService(enUsMockApi, {
      getCurrentLanguage: () => 'en-US',
    } as never)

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
