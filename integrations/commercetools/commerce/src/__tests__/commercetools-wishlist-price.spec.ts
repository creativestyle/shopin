import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { fakeStores } from './fake-stores'
import { image, tailoring, tailoringApi } from './fake-tailoring'
import { WishlistService } from '..'

function price(
  id: string,
  centAmount: number,
  currencyCode: string,
  country?: string
) {
  return {
    id,
    value: {
      centAmount,
      currencyCode,
      type: 'centPrecision' as const,
      fractionDigits: 2,
    },
    ...(country && { country }),
  }
}

type Price = ReturnType<typeof price>

function lineItem(id: string, prices: Price[]) {
  return {
    id,
    productId: `product-${id}`,
    name: { 'de-DE': `Product ${id}` },
    variant: { id: 1, prices },
  }
}

// The product projection as commercetools returns it with Price Selection:
// `price` is the one price it picked for the store, absent when it picked none.
function projection(id: string, selected?: Price) {
  return {
    id: `product-${id}`,
    createdAt: '2020-01-01T00:00:00.000Z',
    name: { 'de-DE': `Product ${id}` },
    slug: { 'de-DE': `product-${id}` },
    masterVariant: { id: 1, ...(selected && { price: selected }) },
  }
}

function createService(
  language: string,
  lineItems: unknown[],
  projections: unknown[],
  {
    channels = [],
    tailorings = [],
  }: { channels?: string[]; tailorings?: unknown[] } = {}
) {
  const shoppingList = { id: 'wishlist-1', version: 1, lineItems }
  const execute = (body: unknown) => ({
    execute: async () => ({ body }),
  })
  const projectionsGet = mock.fn<(request: { queryArgs: object }) => unknown>(
    () => execute({ results: projections })
  )
  // The shopper's token reads the list only: products and their tailoring go through the server client
  const userClient = {
    me: () => ({
      shoppingLists: () => ({
        withId: () => ({ get: () => execute(shoppingList) }),
      }),
    }),
  }
  const tailoring = tailoringApi({ products: [tailorings] })
  const productClient = {
    productProjections: () => ({ get: projectionsGet }),
    ...tailoring.api,
  }
  const userClientService = { getClient: async () => userClient }
  const languageProvider = { getCurrentLanguage: () => language }
  const service = new WishlistService(
    userClientService as never,
    languageProvider as never,
    fakeStores(...channels),
    productClient as never
  )
  return {
    service,
    projectionsGet,
    tailoringGet: tailoring.get,
    tailoringStore: tailoring.inStoreKeyWithStoreKeyValue,
  }
}

describe('CommercetoolsWishlistService price selection', () => {
  it('shows the price commercetools selected for the store, not one from the line item list', async () => {
    const { service, projectionsGet } = createService(
      'de-DE',
      [
        lineItem('a', [
          price('usd', 9900, 'USD', 'US'),
          price('eur-at', 8800, 'EUR', 'AT'),
        ]),
      ],
      [projection('a', price('eur-de', 3000, 'EUR', 'DE'))]
    )

    const wishlist = await service.getWishlist('wishlist-1')

    assert.ok(
      calledWith(
        projectionsGet,
        (request: { queryArgs?: Record<string, unknown> }) =>
          Object.keys(request).length === 1 &&
          request.queryArgs?.priceCurrency === 'EUR' &&
          request.queryArgs.priceCountry === 'DE'
      )
    )
    assert.deepEqual(wishlist.items[0]?.product.price, {
      regularPriceInCents: 3000,
      currency: 'EUR',
      fractionDigits: 2,
    })
    assert.equal(wishlist.items[0]?.product.slug, 'product-a')
  })

  for (const [currencyCode, centAmount, fractionDigits] of [
    ['EUR', 1235, 2],
    ['JPY', 1200, 0],
  ] as const) {
    it(`shows a highPrecision ${currencyCode} price in the currency's ${fractionDigits} digits, not the precise amount's`, async () => {
      const selected = price('de', centAmount, currencyCode, 'DE')
      const { service } = createService(
        'de-DE',
        [lineItem('a', [])],
        [
          projection('a', {
            ...selected,
            value: {
              ...selected.value,
              type: 'highPrecision',
              fractionDigits: 4,
            } as never,
          }),
        ]
      )

      const wishlist = await service.getWishlist('wishlist-1')

      assert.equal(
        wishlist.items[0]?.product.price?.fractionDigits,
        fractionDigits
      )
    })
  }

  it('keeps an item commercetools selected no price for, without a price', async () => {
    const { service } = createService(
      'de-DE',
      [lineItem('a', [price('eur-de', 3000, 'EUR', 'DE')])],
      [projection('a')]
    )

    const wishlist = await service.getWishlist('wishlist-1')

    assert.equal(wishlist.itemCount, 1)
    assert.equal(wishlist.items[0]?.product.price, undefined)
  })

  it("is selected by the store's distribution channel, like the product page", async () => {
    const { service, projectionsGet } = createService(
      'de-DE',
      [lineItem('a', [price('eur-de', 3000, 'EUR', 'DE')])],
      [projection('a')],
      { channels: ['eu-channel'] }
    )

    await service.getWishlist('wishlist-1')

    assert.ok(
      calledWith(
        projectionsGet,
        (request: { queryArgs: Record<string, unknown> }) =>
          request.queryArgs.priceChannel === 'eu-channel'
      )
    )
  })

  it("shows the store's published tailoring: the tailored name and image", async () => {
    const { service, tailoringGet, tailoringStore } = createService(
      'de-DE',
      [lineItem('a', [])],
      [
        {
          ...projection('a'),
          masterVariant: { id: 1, images: [image('shirt-a')] },
        },
      ],
      {
        tailorings: [
          tailoring('t-a', 'product-a', {
            name: { 'de-DE': 'Hemd Berlin' },
            variants: [{ id: 1, images: [image('berlin-a')] }],
          }),
        ],
      }
    )

    const wishlist = await service.getWishlist('wishlist-1')

    assert.partialDeepStrictEqual(wishlist.items[0]?.product, {
      name: 'Hemd Berlin',
      image: { src: image('berlin-a').url },
    })
    assert.equal(tailoringGet.mock.callCount(), 1)
    assert.ok(calledWith(tailoringStore, { storeKey: 'eu-store' }))
  })
})
