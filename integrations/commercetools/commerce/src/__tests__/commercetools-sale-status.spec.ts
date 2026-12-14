import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { LineItemNotSoldError } from '@core/contracts/cart/cart'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { CartService } from '../services/cart.service'
import { ProductService } from '../services/product.service'
import { fakeStores } from './fake-stores'
import { fakeTailoredSlugs, tailoringApi } from './fake-tailoring'

const price = {
  id: 'price-1',
  value: {
    type: 'centPrecision',
    currencyCode: 'EUR',
    centAmount: 1000,
    fractionDigits: 2,
  },
}

const variant = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  sku: `SKU-${id}`,
  price,
  ...extra,
})

const product = (id: string, variants: Record<string, unknown>[]) => ({
  id,
  createdAt: '2026-01-01T00:00:00.000Z',
  name: { 'de-DE': id },
  slug: { 'de-DE': id },
  masterVariant: variants[0],
  variants: variants.slice(1),
})

/** The published projections commercetools answers, with stores of these distribution channels */
function createService(
  products: Record<string, unknown>[],
  ...channels: string[]
) {
  const get = mock.fn<(request: { queryArgs: object }) => unknown>(() => ({
    execute: async () => ({ body: { results: products } }),
  }))
  const client = { productProjections: () => ({ get }), ...tailoringApi().api }
  const service = new ProductService(
    client as never,
    { getCurrentLanguage: () => 'de-DE' } as never,
    fakeStores(...channels),
    fakeTailoredSlugs(client)
  )
  return { service, get }
}

describe('CommercetoolsProductService.getSaleStatus', () => {
  it('reads the published projections of the products asked, priced like a cart line of the store', async () => {
    const { service, get } = createService(
      [product('prod-1', [variant(1)])],
      'eu-channel'
    )

    await service.getSaleStatus([
      { productId: 'prod-1', variantId: '1' },
      { productId: 'prod-1', variantId: '2' },
      { productId: 'prod-2' },
    ])

    assert.equal(get.mock.callCount(), 1)
    assert.ok(
      calledWith(
        get,
        (request: { queryArgs: Record<string, unknown> }) =>
          request.queryArgs.where === 'id in ("prod-1", "prod-2")' &&
          request.queryArgs.staged === false &&
          request.queryArgs.limit === 2 &&
          request.queryArgs.priceCurrency === 'EUR' &&
          request.queryArgs.priceCountry === 'DE' &&
          request.queryArgs.priceChannel === 'eu-channel'
      )
    )
  })

  it('tells each variant apart by its sale and stock, in the order asked', async () => {
    const { service } = createService([
      product('prod-1', [
        variant(1),
        variant(2, { availability: { availableQuantity: 4 } }),
        variant(3, { availability: { availableQuantity: 0 } }),
        variant(4, { price: undefined }),
        variant(5, { availability: { availableQuantity: -2 } }),
      ]),
    ])

    const statuses = await service.getSaleStatus([
      { productId: 'prod-1', variantId: '5' },
      { productId: 'prod-1', variantId: '1' },
      { productId: 'prod-1', variantId: '2' },
      { productId: 'prod-1', variantId: '3' },
      { productId: 'prod-1', variantId: '4' },
      { productId: 'prod-1', variantId: '9' },
      { productId: 'unpublished-or-deleted', variantId: '1' },
    ])

    assert.deepEqual(statuses, [
      { sold: true, availableQuantity: 0 },
      { sold: true },
      { sold: true, availableQuantity: 4 },
      { sold: true, availableQuantity: 0 },
      { sold: false },
      { sold: false },
      { sold: false },
    ])
  })

  it('finds the variant by sku when the line names no variant id, else takes the master variant', async () => {
    const { service } = createService([
      product('prod-1', [
        variant(1),
        variant(2, { availability: { availableQuantity: 4 } }),
      ]),
    ])

    const statuses = await service.getSaleStatus([
      { productId: 'prod-1', sku: 'SKU-2' },
      { productId: 'prod-1', sku: 'SKU-gone' },
      { productId: 'prod-1' },
    ])

    assert.deepEqual(statuses, [
      { sold: true, availableQuantity: 4 },
      { sold: false },
      { sold: true },
    ])
  })

  it('asks nothing for no variants', async () => {
    const { service, get } = createService([])

    assert.deepEqual(await service.getSaleStatus([]), [])
    assert.equal(get.mock.callCount(), 0)
  })
})

describe('CommercetoolsCartService.addToCart refused', () => {
  afterEach(() => mock.restoreAll())

  const refusal = (error: Record<string, unknown>) =>
    Object.assign(new Error('refused'), {
      statusCode: 400,
      body: { errors: [error] },
    })

  /** What addToCart rejects with when commercetools answers the update with `error` */
  async function addToCartRefusedWith(error: Error) {
    const post = mock.fn(() => ({
      execute: async () => {
        throw error
      },
    }))
    const client = {
      me: () => ({ carts: () => ({ withId: () => ({ post }) }) }),
    }
    mock.method(
      CartService.prototype as unknown as { getCartVersion: () => unknown },
      'getCartVersion',
      async () => 3
    )
    const service = new CartService(
      { getClient: () => client } as never,
      { getClient: () => client } as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      fakeStores()
    )
    return service.addToCart('cart-1', 'product-1', '1', 1).then(
      () => undefined,
      (e: unknown) => e
    )
  }

  for (const [why, error] of [
    ['has no price for the cart', { code: 'MatchingPriceNotFound' }],
    ['is not in the store', { code: 'ProductPresenceError' }],
    [
      'no longer exists',
      { code: 'ReferencedResourceNotFound', typeId: 'product' },
    ],
  ] as const) {
    it(`as no longer sold when the product ${why}, keeping the platform's error`, async () => {
      const platformError = refusal(error)
      const rejected = await addToCartRefusedWith(platformError)

      assert.ok(rejected instanceof LineItemNotSoldError)
      assert.equal(rejected.cause, platformError)
    })
  }

  it('with the error as it is for any other refusal', async () => {
    const channelGone = refusal({
      code: 'ReferencedResourceNotFound',
      typeId: 'channel',
    })

    assert.equal(await addToCartRefusedWith(channelGone), channelGone)
  })
})

describe('CommercetoolsCartService.addLineItems', () => {
  afterEach(() => mock.restoreAll())

  it("posts every line in one update, each priced by the store's distribution channel", async () => {
    const post = mock.fn<
      (update: { body: { version: number; actions: unknown[] } }) => unknown
    >(() => ({
      execute: async () => {
        throw new Error('stop after the call')
      },
    }))
    const client = {
      me: () => ({ carts: () => ({ withId: () => ({ post }) }) }),
    }
    mock.method(
      CartService.prototype as unknown as { getCartVersion: () => unknown },
      'getCartVersion',
      async () => 3
    )
    const service = new CartService(
      { getClient: () => client } as never,
      { getClient: () => client } as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      fakeStores('eu-channel')
    )

    await service
      .addLineItems('cart-1', [
        { productId: 'product-1', variantId: '2', quantity: 3 },
        { productId: 'product-2', quantity: 1 },
      ])
      .catch(() => undefined)

    assert.equal(post.mock.callCount(), 1)
    const { version, actions } = post.mock.calls[0]!.arguments[0].body
    const channel = { typeId: 'channel', id: 'eu-channel' }
    assert.equal(version, 3)
    assert.equal(actions.length, 2)
    assert.partialDeepStrictEqual(actions[0], {
      action: 'addLineItem',
      productId: 'product-1',
      variantId: 2,
      quantity: 3,
      distributionChannel: channel,
    })
    assert.partialDeepStrictEqual(actions[1], {
      action: 'addLineItem',
      productId: 'product-2',
      quantity: 1,
      distributionChannel: channel,
    })
    assert.equal((actions[1] as { variantId?: number }).variantId, undefined)
  })
})
