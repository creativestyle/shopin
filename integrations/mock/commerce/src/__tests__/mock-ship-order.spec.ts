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
import { MockOrderHooksController, shipOrder } from '../test-hooks'

const price = { regularPriceInCents: 100, currency: 'EUR' }

/** A placed order of `quantities`, one line each, in the mock's store. */
function placed(...quantities: number[]): OrderResponse {
  const id = `order-${randomUUID()}`
  const order = OrderResponseSchema.parse({
    id,
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    orderState: 'Open',
    lineItems: quantities.map((quantity, index) => ({
      id: `line-${index + 1}`,
      productId: `p-${index + 1}`,
      name: `Product ${index + 1}`,
      quantity,
      price,
      total: price,
    })),
    subtotal: price,
    grandTotal: price,
    currency: 'EUR',
    itemCount: quantities.reduce((sum, q) => sum + q, 0),
    deliveries: [],
    returnItems: [],
  })
  orderStore.set(id, order)
  return order
}

const shipped = (order: OrderResponse, count: 1 | 2) =>
  OrderResponseSchema.parse(shipOrder(order.id, count))

describe('shipOrder', () => {
  it('ships every item in one delivery with a linked parcel', () => {
    const order = placed(1, 2)

    const { orderState, deliveries } = shipped(order, 1)

    assert.equal(orderState, 'Shipped')
    assert.equal(deliveries.length, 1)
    assert.deepEqual(deliveries[0].items, [
      { lineItemId: 'line-1', quantity: 1 },
      { lineItemId: 'line-2', quantity: 2 },
    ])
    assert.match(deliveries[0].parcels[0].trackingUrl ?? '', /^https:\/\//)
    assert.deepEqual(orderStore.get(order.id)?.deliveries, deliveries)
  })

  it('splits the lines over two deliveries, every line once', () => {
    const { deliveries } = shipped(placed(1, 1, 1), 2)

    assert.deepEqual(
      deliveries.map((d) => d.items.map((item) => item.lineItemId)),
      [['line-1', 'line-2'], ['line-3']]
    )
    const [unlinked, untracked] = deliveries[1].parcels
    assert.ok(unlinked.trackingNumber && !unlinked.trackingUrl)
    assert.equal(untracked.trackingNumber, undefined)
  })

  it('splits a single line by its quantity', () => {
    const { deliveries } = shipped(placed(3), 2)

    assert.deepEqual(
      deliveries.map((d) => d.items),
      [
        [{ lineItemId: 'line-1', quantity: 2 }],
        [{ lineItemId: 'line-1', quantity: 1 }],
      ]
    )
  })

  it('ships an order sent to several addresses in one delivery per address, whatever the count', () => {
    const address = (city: string) => ({
      firstName: 'Ada',
      lastName: 'Lovelace',
      streetName: 'Main Street 1',
      postalCode: '10115',
      city,
      country: 'DE',
    })
    const order = placed(1, 2)
    orderStore.set(order.id, {
      ...order,
      shippingSplit: [
        {
          key: 'home',
          address: address('Berlin'),
          lines: [
            { lineItemId: 'line-1', quantity: 1 },
            { lineItemId: 'line-2', quantity: 1 },
          ],
        },
        {
          key: 'gift',
          address: address('Hamburg'),
          lines: [{ lineItemId: 'line-2', quantity: 1 }],
        },
        { key: 'empty', address: address('Bremen'), lines: [] },
      ],
    })

    const { deliveries } = shipped(order, 2)

    assert.deepEqual(
      deliveries.map(({ shippingKey, items }) => [shippingKey, items]),
      [
        [
          'home',
          [
            { lineItemId: 'line-1', quantity: 1 },
            { lineItemId: 'line-2', quantity: 1 },
          ],
        ],
        ['gift', [{ lineItemId: 'line-2', quantity: 1 }]],
      ]
    )
    assert.ok(deliveries.every((d) => d.parcels[0]?.trackingUrl))
  })

  it('refuses two deliveries of a single item, an order shipped already and an unknown order', () => {
    const single = placed(1)
    assert.throws(() => shipOrder(single.id, 2), ConflictException)
    assert.deepEqual(orderStore.get(single.id)?.deliveries, [])

    const order = placed(1)
    shipOrder(order.id, 1)
    assert.throws(() => shipOrder(order.id, 1), ConflictException)

    assert.throws(() => shipOrder('no-such-order', 1), NotFoundException)
  })
})

describe('the ship hook', () => {
  const hook = (value?: string) =>
    new MockOrderHooksController({ get: () => value } as never)

  it('is not found unless MOCK_COMMERCE_TEST_HOOKS is exactly true', () => {
    const order = placed(1)
    for (const value of [undefined, '', 'TRUE', '1']) {
      assert.throws(
        () => hook(value).ship(order.id, { deliveries: 1 }),
        NotFoundException
      )
    }
    assert.equal(orderStore.get(order.id)?.orderState, 'Open')
  })

  it('ships in one delivery by default and refuses another count', () => {
    const order = placed(1, 1)
    assert.throws(
      () => hook('true').ship(order.id, { deliveries: 3 }),
      BadRequestException
    )

    hook('true').ship(order.id, {})

    assert.equal(orderStore.get(order.id)?.deliveries.length, 1)
  })
})
