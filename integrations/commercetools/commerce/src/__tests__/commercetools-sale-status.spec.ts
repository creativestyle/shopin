import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  InsufficientStockError,
  LineItemNotSoldError,
} from '@core/contracts/cart/cart'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { CartService } from '../services/cart.service'
import { ProductService } from '../services/product.service'
import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import { fakeStores, fakeStoresAnswering } from './fake-stores'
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
      inStoreKeyWithStoreKeyValue: (): unknown => client,
      me: () => ({ carts: () => ({ withId: () => ({ post }) }) }),
    }
    // The stock check has tests of its own
    mock.method(
      CartService.prototype as unknown as { checkStock: () => unknown },
      'checkStock',
      async () => undefined
    )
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
      inStoreKeyWithStoreKeyValue: (): unknown => client,
      me: () => ({ carts: () => ({ withId: () => ({ post }) }) }),
      // The line without a variant id is asked which model its product is of
      productProjections: () => ({
        withId: () => ({
          get: () => ({
            execute: async () => ({ body: product('product-2', [variant(1)]) }),
          }),
        }),
      }),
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

describe('CommercetoolsProductService.getProduct stock', () => {
  it('has each variant’s stock up to the per-line cap, none where the variant has no inventory entry', async () => {
    const { service } = createService([
      product('prod-1', [
        variant(1, { availability: { availableQuantity: 4 } }),
        variant(2, { availability: { availableQuantity: 0 } }),
        variant(3),
        variant(4, { availability: { availableQuantity: -2 } }),
        variant(5, { availability: { availableQuantity: 150 } }),
      ]),
    ])

    const { product: found } = await service.getProduct('prod-1')

    assert.deepEqual(
      found.variants?.map(({ id, availableQuantity }) => [
        id,
        availableQuantity,
      ]),
      [
        ['1', 4],
        ['2', 0],
        ['3', undefined],
        ['4', 0],
        ['5', CART_LINE_ITEM_MAX_QUANTITY],
      ]
    )
  })
})

describe('CommercetoolsCartService.addToCart stock', () => {
  afterEach(() => mock.restoreAll())

  type Line = { productId: string; variantId: number; quantity: number }

  /** A store whose active exclusion selection leaves out the master variant (SKU-1) of prod-1 */
  const storesExcludingMaster = () =>
    fakeStoresAnswering({
      id: 'store-id',
      productSelections: [
        {
          productSelection: {
            id: 'sel-ex',
            obj: { mode: 'IndividualExclusion' },
          },
          active: true,
        },
      ],
    })

  /** addToCart for a product commercetools answers as `projection` (none: 404), a cart of `lines` and `stores` */
  async function addToCart(
    projection: Record<string, unknown> | undefined,
    lines: Line[],
    variantId: string | undefined,
    quantity: number,
    stores = fakeStores(),
    expectedVersion?: number
  ) {
    const get = mock.fn<(request: { queryArgs: object }) => unknown>(() => ({
      execute: async () => {
        if (!projection) {
          throw Object.assign(new Error('not found'), { statusCode: 404 })
        }
        return { body: projection }
      },
    }))
    const withId = mock.fn<(id: { ID: string }) => unknown>(() => ({ get }))
    const answer = (body: unknown) => ({ execute: async () => ({ body }) })
    const server = {
      productProjections: () => ({ withId }),
      inStoreKeyWithStoreKeyValue: () => ({
        productProjections: () => ({
          withId: () => ({ head: () => answer(undefined) }),
        }),
        productSelectionAssignments: () => ({
          get: () =>
            answer({
              results: [
                {
                  product: { typeId: 'product', id: 'prod-1' },
                  productSelection: {
                    typeId: 'product-selection',
                    id: 'sel-ex',
                  },
                  variantExclusion: { skus: ['SKU-1'] },
                },
              ],
            }),
        }),
      }),
    }
    const cartRead = mock.method(
      CartService.prototype as unknown as { getRawCart: () => unknown },
      'getRawCart',
      async () => ({
        version: 7,
        lineItems: lines.map(({ productId, variantId, quantity }) => ({
          productId,
          variant: { id: variantId },
          quantity,
        })),
      })
    )
    const sent = mock.method(
      CartService.prototype as unknown as {
        sendLineItems: (...args: unknown[]) => unknown
      },
      'sendLineItems',
      async () => 'added'
    )
    const service = new CartService(
      {} as never,
      { getClient: () => server } as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      stores
    )
    const result = await service
      .addToCart('cart-1', 'prod-1', variantId, quantity, { expectedVersion })
      .catch((error: unknown) => error)
    return {
      result,
      addedVariantIds: sent.mock.calls[0]?.arguments[3],
      /** The caller's version (pinned) and the one the stock check read, as the add was sent */
      sentVersions: [
        sent.mock.calls[0]?.arguments[4],
        (sent.mock.calls[0]?.arguments[5] as { version: number } | undefined)
          ?.version,
      ],
      /** What the add reads again before it is sent once more */
      reread: (
        sent.mock.calls[0]?.arguments[5] as
          | { reread: () => Promise<number | undefined> }
          | undefined
      )?.reread,
      cartRead: cartRead.mock.callCount() > 0,
      productReads: withId.mock.callCount(),
      asked: { withId, get },
    }
  }

  const stocked = product('prod-1', [
    variant(1, { availability: { availableQuantity: 1 } }),
    variant(2, { availability: { availableQuantity: 3 } }),
    variant(3),
    variant(4, { availability: { availableQuantity: 150 } }),
  ])
  const lines: Line[] = [
    { productId: 'prod-1', variantId: 2, quantity: 2 },
    { productId: 'prod-1', variantId: 1, quantity: 1 },
    { productId: 'prod-2', variantId: 2, quantity: 5 },
  ]

  it('refuses more than the stock, counting the cart’s lines of the variant, naming the stock and adding nothing', async () => {
    const { result, addedVariantIds, asked } = await addToCart(
      stocked,
      lines,
      '2',
      2
    )

    assert.ok(result instanceof InsufficientStockError)
    assert.equal(result.availableQuantity, 3)
    assert.equal(addedVariantIds, undefined)
    assert.ok(calledWith(asked.withId, { ID: 'prod-1' }))
    assert.ok(calledWith(asked.get, { queryArgs: { staged: false } }))
  })

  it('adds up to the stock', async () => {
    const { result, addedVariantIds } = await addToCart(stocked, lines, '2', 1)

    assert.equal(result, 'added')
    assert.deepEqual(addedVariantIds, [2])
  })

  it('refuses an add past the stock on its own without reading the cart, naming no more than the per-line cap', async () => {
    const { result, cartRead } = await addToCart(stocked, [], '4', 151)

    assert.ok(result instanceof InsufficientStockError)
    assert.equal(result.availableQuantity, CART_LINE_ITEM_MAX_QUANTITY)
    assert.equal(cartRead, false)
  })

  it('takes the master variant’s stock when the add names no variant and the store sells every variant', async () => {
    const { result } = await addToCart(stocked, lines, undefined, 1)

    assert.ok(result instanceof InsufficientStockError)
    assert.equal(result.availableQuantity, 1)
  })

  it('takes the stock of the first variant the store offers when the add names none, and adds that one', async () => {
    const refused = await addToCart(
      stocked,
      lines,
      undefined,
      2,
      storesExcludingMaster()
    )
    const added = await addToCart(
      stocked,
      lines,
      undefined,
      1,
      storesExcludingMaster()
    )

    assert.ok(refused.result instanceof InsufficientStockError)
    assert.equal(refused.result.availableQuantity, 3)
    assert.equal(added.result, 'added')
    assert.deepEqual(added.addedVariantIds, [2])
    assert.equal(added.productReads, 1)
  })

  it('refuses a variant outside the store’s assortment as not sold, before its stock', async () => {
    const { result, addedVariantIds, cartRead } = await addToCart(
      stocked,
      lines,
      '1',
      5,
      storesExcludingMaster()
    )

    assert.ok(result instanceof LineItemNotSoldError)
    assert.equal(addedVariantIds, undefined)
    assert.equal(cartRead, false)
  })

  it('adds any quantity of a variant without an inventory entry, without reading the cart', async () => {
    const { result, cartRead } = await addToCart(stocked, lines, '3', 50)

    assert.equal(result, 'added')
    assert.equal(cartRead, false)
  })

  it('leaves an unknown product or variant for the add to refuse', async () => {
    assert.equal((await addToCart(undefined, lines, '2', 1)).result, 'added')
    assert.equal((await addToCart(stocked, lines, '9', 1)).result, 'added')
  })

  it('sends the add at the cart version the stock check read, so the cart is read once', async () => {
    const { sentVersions } = await addToCart(stocked, lines, '2', 1)

    assert.deepEqual(sentVersions, [undefined, 7])
  })

  it('sends the add pinned to the caller’s version', async () => {
    const { sentVersions } = await addToCart(
      stocked,
      lines,
      '2',
      1,
      fakeStores(),
      2
    )

    assert.deepEqual(sentVersions, [2, 7])
  })

  it('checks the stock again before the add is sent once more', async () => {
    const cartLines = [...lines]
    const { reread } = await addToCart(stocked, cartLines, '2', 1)
    // Another add of the variant landed first
    cartLines.push({ productId: 'prod-1', variantId: 2, quantity: 1 })

    await assert.rejects(
      reread?.() ?? Promise.resolve(),
      (error) =>
        error instanceof InsufficientStockError && error.availableQuantity === 3
    )
  })

  it('leaves the version to the write when the stock check read no cart', async () => {
    const { sentVersions } = await addToCart(stocked, lines, '3', 1)

    assert.deepEqual(sentVersions, [undefined, undefined])
  })
})
