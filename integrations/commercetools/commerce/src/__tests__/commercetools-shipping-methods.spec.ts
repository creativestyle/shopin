import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fakeStores } from './fake-stores'
import { ShippingMethodsResponseSchema } from '@core/contracts/cart/shipping-method'
import { CartService } from '..'

function rate(centAmount: number, currencyCode: string, isMatching?: boolean) {
  return {
    price: { centAmount, currencyCode, fractionDigits: 2 },
    ...(isMatching !== undefined && { isMatching }),
  }
}

type Rate = ReturnType<typeof rate>

function shippingMethod(
  id: string,
  rates: Rate[][],
  extra: Record<string, unknown> = {}
) {
  return {
    id,
    name: `method-${id}`,
    zoneRates: rates.map((shippingRates) => ({ shippingRates })),
    ...extra,
  }
}

function createService(language: string, results: unknown[]) {
  // A `Single` cart: its methods are the ones matching the cart
  const cart = {
    id: 'cart-1',
    version: 1,
    totalPrice: { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 },
  }
  const client = {
    inStoreKeyWithStoreKeyValue: (): unknown => client,
    me: () => ({
      carts: () => ({
        withId: () => ({
          get: () => ({ execute: async () => ({ body: cart }) }),
        }),
      }),
    }),
    shippingMethods: () => ({
      matchingCart: () => ({
        get: () => ({
          execute: async () => ({ body: { results } }),
        }),
      }),
    }),
  }
  const userClientService = { getClient: async () => client }
  const languageProvider = { getCurrentLanguage: () => language }
  return new CartService(
    userClientService as never,
    {} as never,
    languageProvider as never,
    fakeStores()
  )
}

describe('CommercetoolsCartService shipping methods', () => {
  it('uses the rate commercetools matched to the cart in a multi-currency zone', async () => {
    const service = createService('de-DE', [
      shippingMethod('a', [
        [rate(900, 'USD', false), rate(500, 'EUR', true), rate(700, 'EUR')],
      ]),
    ])

    const { shippingMethods } = await service.getShippingMethods('cart-1')

    assert.deepEqual(shippingMethods[0]?.price, {
      regularPriceInCents: 500,
      currency: 'EUR',
      fractionDigits: 2,
    })
    assert.deepEqual(ShippingMethodsResponseSchema.parse({ shippingMethods }), {
      shippingMethods,
    })
  })

  it('falls back to the rate in the cart currency when none is marked matching', async () => {
    const service = createService('de-DE', [
      shippingMethod('a', [[rate(900, 'USD')], [rate(700, 'EUR')]]),
    ])

    const { shippingMethods } = await service.getShippingMethods('cart-1')

    assert.deepEqual(shippingMethods[0]?.price, {
      regularPriceInCents: 700,
      currency: 'EUR',
      fractionDigits: 2,
    })
  })

  it("shows a JPY rate and its free-shipping threshold in the currency's own digits", async () => {
    const yen = (centAmount: number) => ({
      centAmount,
      currencyCode: 'JPY',
      fractionDigits: 0,
    })
    const service = createService('de-DE', [
      shippingMethod('a', [
        [{ price: yen(500), freeAbove: yen(5000), isMatching: true } as Rate],
      ]),
    ])

    const { shippingMethods } = await service.getShippingMethods('cart-1')

    assert.equal(shippingMethods[0]?.price.fractionDigits, 0)
    assert.equal(shippingMethods[0]?.freeAbove?.fractionDigits, 0)
  })

  it('omits a method with no usable rate instead of showing it as free', async () => {
    const service = createService('de-DE', [
      shippingMethod('a', [[rate(900, 'USD')]]),
      shippingMethod('b', [[rate(500, 'EUR')]]),
    ])

    const { shippingMethods } = await service.getShippingMethods('cart-1')

    assert.deepEqual(
      shippingMethods.map((method) => method.id),
      ['b']
    )
  })

  it('falls back to the default locale for name, description and delivery time', async () => {
    const service = createService('de-DE', [
      shippingMethod('a', [[rate(500, 'EUR')]], {
        localizedName: { 'en-US': 'Standard' },
        localizedDescription: { 'en-US': 'Standard delivery' },
        custom: { fields: { deliveryTime: { 'en-US': '2-3 business days' } } },
      }),
    ])

    const { shippingMethods } = await service.getShippingMethods('cart-1')

    assert.partialDeepStrictEqual(shippingMethods[0], {
      name: 'Standard',
      description: 'Standard delivery',
      deliveryTime: '2-3 business days',
    })
  })

  it('resolves name, description and delivery time to the request language', async () => {
    const service = createService('de-DE', [
      shippingMethod('a', [[rate(500, 'EUR')]], {
        localizedName: { 'en-US': 'Standard', 'de-DE': 'Standardversand' },
        custom: {
          fields: {
            deliveryTime: { 'en-US': '1 business day', 'de-DE': '1 Werktag' },
          },
        },
      }),
    ])

    const { shippingMethods } = await service.getShippingMethods('cart-1')

    assert.partialDeepStrictEqual(shippingMethods[0], {
      name: 'Standardversand',
      deliveryTime: '1 Werktag',
    })
  })

  it('keeps the method when the deliveryTime field has another type', async () => {
    const service = createService('de-DE', [
      shippingMethod('a', [[rate(500, 'EUR')]], {
        custom: { fields: { deliveryTime: '2-3 days' } },
      }),
    ])

    const { shippingMethods } = await service.getShippingMethods('cart-1')

    assert.equal(shippingMethods.length, 1)
    assert.equal(shippingMethods[0]?.deliveryTime, undefined)
  })
})
