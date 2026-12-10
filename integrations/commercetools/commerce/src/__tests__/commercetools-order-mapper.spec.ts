import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { OrderResponseSchema } from '@core/contracts/order/order'
import { mapOrderToResponse } from '../mappers/order'

function order(states: Record<string, string>) {
  return {
    id: 'order-1',
    version: 4,
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    totalPrice: { centAmount: 500, currencyCode: 'EUR' },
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
