import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { OrderService } from '..'
import { DISCOUNT_EXPAND } from '../schemas/cart'

function order(deliveryTime: unknown) {
  return {
    id: 'order-1',
    version: 1,
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    orderState: 'Open',
    lineItems: [],
    totalPrice: { centAmount: 500, currencyCode: 'EUR', fractionDigits: 2 },
    shippingInfo: {
      shippingMethodName: 'Standard',
      price: { centAmount: 500, currencyCode: 'EUR', fractionDigits: 2 },
      shippingMethod: {
        typeId: 'shipping-method',
        id: 'method-1',
        obj: { custom: { fields: { deliveryTime } } },
      },
    },
  }
}

function createService(
  language: string,
  body: unknown,
  requests: { queryArgs?: { expand?: string[] } }[] = []
) {
  const client = {
    me: () => ({
      orders: () => ({
        withId: () => ({
          get: (request: { queryArgs?: { expand?: string[] } }) => {
            requests.push(request)
            return { execute: async () => ({ body }) }
          },
        }),
      }),
    }),
  }
  const userClientService = { getClient: async () => client }
  const languageProvider = { getCurrentLanguage: () => language }
  return new OrderService(
    userClientService as never,
    {} as never,
    languageProvider as never
  )
}

describe('CommercetoolsOrderService delivery time', () => {
  it('maps the localized deliveryTime custom field of the shipping method', async () => {
    const service = createService(
      'de-DE',
      order({ 'de-DE': '2-3 Werktage', 'en-US': '2-3 business days' })
    )

    const result = await service.getOrder('order-1')

    assert.equal(result.shippingInfo?.deliveryTime, '2-3 Werktage')
  })

  it('still returns the order when the deliveryTime field has another type', async () => {
    const service = createService('de-DE', order('2-3 days'))

    const result = await service.getOrder('order-1')

    assert.equal(result.id, 'order-1')
    assert.equal(result.shippingInfo?.deliveryTime, undefined)
  })
})

describe('CommercetoolsOrderService discount codes', () => {
  it('expands the applied codes and maps them by their text', async () => {
    const requests: { queryArgs?: { expand?: string[] } }[] = []
    const service = createService(
      'en-US',
      {
        ...order(undefined),
        discountCodes: [
          {
            discountCode: {
              typeId: 'discount-code',
              id: 'code-1',
              obj: { code: 'SAVE5' },
            },
            state: 'MatchesCart',
          },
        ],
      },
      requests
    )

    const result = await service.getOrder('order-1')

    assert.ok(
      requests[0]?.queryArgs?.expand?.includes('discountCodes[*].discountCode')
    )
    assert.partialDeepStrictEqual(
      new Set(requests[0]?.queryArgs?.expand),
      new Set(DISCOUNT_EXPAND)
    )
    assert.deepEqual(result.discountCodes, [
      { id: 'code-1', code: 'SAVE5', applied: true },
    ])
  })
})
