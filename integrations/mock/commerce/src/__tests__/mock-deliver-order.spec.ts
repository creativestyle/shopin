import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { randomUUID } from 'crypto'
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common'
import {
  OrderResponseSchema,
  type OrderResponse,
} from '@core/contracts/order/order'
import { orderStore } from '../services/order.service'
import {
  MockOrderHooksController,
  deliverOrder,
  progressReturn,
  shipOrder,
} from '../test-hooks'

const price = { regularPriceInCents: 100, currency: 'EUR' }
const priced = { price, total: price }
const DAY_MS = 24 * 60 * 60 * 1000

/** A placed order of one line of 2, in the mock's store, with a requested return of one if asked. */
function placed(returned = false): OrderResponse {
  const id = `order-${randomUUID()}`
  const order = OrderResponseSchema.parse({
    id,
    version: 1,
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    orderState: 'Open',
    lineItems: [
      {
        id: 'line-1',
        productId: 'p-1',
        name: 'Product',
        quantity: 2,
        ...priced,
      },
    ],
    subtotal: price,
    grandTotal: price,
    currency: 'EUR',
    itemCount: 2,
    deliveries: [],
    returnItems: returned
      ? [
          {
            id: 'return-1',
            lineItemId: 'line-1',
            quantity: 1,
            reason: 'damaged',
            status: 'requested',
            createdAt: '2026-01-10T00:00:00.000Z',
          },
        ]
      : [],
  })
  orderStore.set(id, order)
  return order
}

describe('deliverOrder', () => {
  it('marks a shipped order delivered, today or days ago', () => {
    const order = placed()
    shipOrder(order.id, 1)

    const today = deliverOrder(order.id)
    assert.equal(today.orderState, 'Delivered')
    assert.ok(Date.now() - Date.parse(today.deliveries[0].createdAt) < DAY_MS)

    const earlier = deliverOrder(order.id, 30)
    const age = Date.now() - Date.parse(earlier.deliveries[0].createdAt)
    assert.ok(age >= 30 * DAY_MS && age < 31 * DAY_MS)
    assert.equal(orderStore.get(order.id)?.version, 3)
  })

  it('refuses an order not shipped and an unknown order', () => {
    const order = placed()
    assert.throws(() => deliverOrder(order.id), ConflictException)
    assert.equal(orderStore.get(order.id)?.orderState, 'Open')

    assert.throws(() => deliverOrder('no-such-order'), NotFoundException)
  })
})

describe('progressReturn', () => {
  it('moves a returned item on, leaving the others', () => {
    const order = placed(true)

    const received = progressReturn(order.id, 'return-1', 'received')

    assert.equal(received.returnItems[0].status, 'received')
    assert.equal(
      progressReturn(order.id, 'return-1', 'refunded').returnItems[0].status,
      'refunded'
    )
  })

  it('refuses an unknown item', () => {
    const order = placed(true)
    assert.throws(
      () => progressReturn(order.id, 'no-such-item', 'received'),
      NotFoundException
    )
  })
})

describe('the deliver and return hooks', () => {
  const hook = (value?: string) =>
    new MockOrderHooksController({ get: () => value } as never)

  it('are not found unless MOCK_COMMERCE_TEST_HOOKS is exactly true', () => {
    const order = placed(true)
    shipOrder(order.id, 1)
    for (const value of [undefined, '', 'TRUE']) {
      assert.throws(() => hook(value).deliver(order.id, {}), NotFoundException)
      assert.throws(
        () =>
          hook(value).progressReturn(order.id, 'return-1', {
            status: 'received',
          }),
        NotFoundException
      )
    }
    assert.equal(orderStore.get(order.id)?.orderState, 'Shipped')
  })

  it('refuses days ago that are no whole number and a status the back office does not set', () => {
    const order = placed(true)
    shipOrder(order.id, 1)
    for (const daysAgo of [-1, 1.5, '3']) {
      assert.throws(
        () => hook('true').deliver(order.id, { daysAgo }),
        BadRequestException
      )
    }
    assert.throws(
      () =>
        hook('true').progressReturn(order.id, 'return-1', {
          status: 'requested',
        }),
      BadRequestException
    )

    hook('true').deliver(order.id, { daysAgo: 2 })
    hook('true').progressReturn(order.id, 'return-1', {
      status: 'notRefunded',
    })

    const stored = orderStore.get(order.id)
    assert.equal(stored?.orderState, 'Delivered')
    assert.equal(stored?.returnItems[0].status, 'notRefunded')
  })
})
