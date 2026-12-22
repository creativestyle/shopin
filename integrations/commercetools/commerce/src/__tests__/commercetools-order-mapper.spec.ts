import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { OrderResponseSchema } from '@core/contracts/order/order'
import { mapOrderToResponse, mapOrderToSummary } from '../mappers/order'

function order(states: Record<string, string>) {
  return {
    id: 'order-1',
    version: 4,
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    totalPrice: { centAmount: 500, currencyCode: 'EUR', fractionDigits: 2 },
    lineItems: [],
    ...states,
  }
}

describe('mapOrderToResponse status', () => {
  it('shows the neutral status and keeps the platform states as provider detail', () => {
    const response = OrderResponseSchema.parse(
      mapOrderToResponse(
        order({
          orderState: 'Confirmed',
          shipmentState: 'Delayed',
          paymentState: 'Paid',
        }),
        'en-US'
      )
    )

    assert.equal(response.orderState, 'Processing')
    assert.deepEqual(response.providerStatus, {
      orderState: 'Confirmed',
      shipmentState: 'Delayed',
      paymentState: 'Paid',
    })
  })

  it('keeps the platform states out of the order itself', () => {
    const response = mapOrderToResponse(
      order({
        orderState: 'Confirmed',
        shipmentState: 'Delayed',
        paymentState: 'Paid',
      }),
      'en-US'
    )

    assert.ok(!('shipmentState' in response))
    assert.ok(!('paymentState' in response))
  })

  it('leaves out the platform states it does not have', () => {
    const response = mapOrderToResponse(order({ orderState: 'Open' }), 'en-US')

    assert.deepEqual(response.providerStatus, { orderState: 'Open' })
  })

  it('parses without a version', () => {
    const response = mapOrderToResponse(order({ orderState: 'Open' }), 'en-US')

    assert.equal(
      OrderResponseSchema.safeParse({ ...response, version: undefined })
        .success,
      true
    )
  })
})

describe('mapOrderToSummary currency digits', () => {
  it("shows a JPY order total in the currency's own digits", () => {
    const response = mapOrderToSummary(
      {
        ...order({ orderState: 'Open' }),
        totalPrice: {
          centAmount: 1200,
          currencyCode: 'JPY',
          fractionDigits: 0,
        },
      },
      'en-US'
    )

    assert.equal(response.grandTotal.fractionDigits, 0)
  })
})

describe('mapOrderToResponse gift lines', () => {
  it("marks the order's gift line, so a reorder can leave it to the discount", () => {
    const response = mapOrderToResponse(
      {
        ...order({ orderState: 'Open' }),
        lineItems: [
          {
            id: 'li-gift',
            productId: 'p-1',
            quantity: 1,
            lineItemMode: 'GiftLineItem',
            price: {
              value: {
                centAmount: 1000,
                currencyCode: 'EUR',
                fractionDigits: 2,
                type: 'centPrecision',
              },
            },
            totalPrice: {
              centAmount: 0,
              currencyCode: 'EUR',
              fractionDigits: 2,
            },
          },
        ],
      },
      'en-US'
    )

    assert.equal(response.lineItems[0]?.isGift, true)
    assert.equal(OrderResponseSchema.safeParse(response).success, true)
  })
})

describe('mapOrderToResponse line slugs', () => {
  const withSlug = (productSlug?: Record<string, string>) =>
    mapOrderToResponse(
      {
        ...order({ orderState: 'Open' }),
        lineItems: [
          {
            id: 'li-1',
            productId: 'p-1',
            quantity: 1,
            ...(productSlug && { productSlug }),
            price: {
              value: {
                type: 'centPrecision',
                centAmount: 1000,
                currencyCode: 'EUR',
                fractionDigits: 2,
              },
            },
            totalPrice: {
              centAmount: 1000,
              currencyCode: 'EUR',
              fractionDigits: 2,
            },
          },
        ],
      },
      'de-DE'
    ).lineItems[0]

  it("keeps the line's slug in every language next to the request language's, so the storefront can expire each page", () => {
    const line = withSlug({ 'en-US': 'shirt', 'de-DE': 'hemd' })

    assert.equal(line?.productSlug, 'hemd')
    assert.deepEqual(line?.slugByLocale, { 'en-US': 'shirt', 'de-DE': 'hemd' })
  })

  it('has no slug per locale for a line without a slug', () => {
    assert.equal(withSlug()?.slugByLocale, undefined)
  })
})
