import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import {
  OrderMessagesController,
  readNotification,
} from '../sales/order-messages.controller'
import { COUNTED_ORDERS, SalesCounter } from '../sales/sales-counter'
import { fakeSalesProject } from './support/fake-sales-project'

const ORDER_ID = '8f1c2d6e-3b5a-4c7d-9e0f-1a2b3c4d5e6f'
const NOW = Date.parse('2026-12-23T12:00:00.000Z')

const message = (more: object = {}) => ({
  notificationType: 'Message',
  projectKey: 'shop',
  id: 'message-1',
  sequenceNumber: 1,
  resource: { typeId: 'order', id: ORDER_ID },
  resourceVersion: 1,
  type: 'OrderCreated',
  ...more,
})

/** As a Pub/Sub push subscription posts it: base64 in a JSON envelope */
const pushed = (notification: object) => ({
  message: {
    data: Buffer.from(JSON.stringify(notification)).toString('base64'),
    messageId: '1',
  },
  subscription: 'projects/shop/subscriptions/orders',
})

describe('an order notification', () => {
  for (const [name, body] of [
    ['an OrderCreated message', message()],
    ['an OrderImported message', message({ type: 'OrderImported' })],
    [
      'a message too large for its queue',
      message({
        type: undefined,
        payloadNotIncluded: {
          reason: 'too large',
          payloadType: 'OrderCreated',
        },
      }),
    ],
    [
      'a ResourceCreated change',
      {
        notificationType: 'ResourceCreated',
        resource: { typeId: 'order', id: ORDER_ID },
        version: 1,
      },
    ],
    ['a message in a Pub/Sub push envelope', pushed(message())],
  ] as const) {
    it(`names the new order: ${name}`, () => {
      assert.equal(readNotification(body)?.createdOrderId, ORDER_ID)
    })
  }

  for (const [name, body] of [
    ['another message of the order', message({ type: 'OrderStateChanged' })],
    [
      'an update of the order',
      {
        notificationType: 'ResourceUpdated',
        resource: { typeId: 'order', id: ORDER_ID },
      },
    ],
  ] as const) {
    it(`is an order notification that creates none: ${name}`, () => {
      assert.deepEqual(readNotification(body), {})
    })
  }

  for (const [name, body] of [
    [
      'a message of another resource',
      message({ resource: { typeId: 'customer', id: ORDER_ID } }),
    ],
    [
      'an id that is no commercetools id',
      message({ resource: { typeId: 'order', id: '../carts' } }),
    ],
    [
      'an EventBridge event posted whole, without the input transformer',
      { 'version': '0', 'detail-type': 'OrderCreated', 'detail': message() },
    ],
    ['an envelope without JSON', { message: { data: 'bm90IGpzb24=' } }],
    ['an empty body', {}],
    ['no body', undefined],
  ] as const) {
    it(`is no order notification: ${name}`, () => {
      assert.equal(readNotification(body), undefined)
    })
  }
})

describe('the order messages route', () => {
  const route = (counter?: SalesCounter) =>
    new OrderMessagesController({ counter } as never)

  /** A project with the order, and a counter over it */
  function project() {
    const fake = fakeSalesProject()
    fake.orders.set(ORDER_ID, {
      id: ORDER_ID,
      createdAt: new Date(NOW - 60_000).toISOString(),
      orderState: 'Open',
      lineItems: [{ productId: 'prod-a', quantity: 2 }],
    })
    return { fake, counter: new SalesCounter(fake.client, 30, () => NOW) }
  }
  const failing = (statusCode: number, code: string) => () =>
    Object.assign(new Error(code), { statusCode, body: { errors: [{ code }] } })

  it('is not there while the shop config names no bestSellingDays', async () => {
    await assert.rejects(route().receive(message()), NotFoundException)
  })

  it('counts the order a creation names', async () => {
    const { fake, counter } = project()

    await route(counter).receive(message())

    assert.deepEqual([...fake.objects(COUNTED_ORDERS).keys()], [ORDER_ID])
  })

  it('answers any other notification without asking commercetools, so the queue does not send it again', async () => {
    const { fake, counter } = project()

    await route(counter).receive(message({ type: 'OrderStateChanged' }))

    assert.equal(fake.calls.orderReads, 0)
  })

  it('answers an order commercetools does not know, so the queue does not send it again', async () => {
    const { fake, counter } = project()
    fake.orders.clear()
    const logged = mock.method(Logger.prototype, 'error', () => undefined)
    try {
      await route(counter).receive(message())

      assert.equal(fake.objects(COUNTED_ORDERS).size, 0)
      assert.equal(
        logged.mock.callCount(),
        0,
        'no error, just nothing to count'
      )
    } finally {
      logged.mock.restore()
    }
  })

  for (const [status, code] of [
    [503, 'ServiceUnavailable'],
    [429, 'TooManyRequests'],
    [504, 'GatewayTimeout'],
    [502, 'BadGateway'],
    [409, 'ConcurrentModification'],
  ] as const) {
    it(`answers 503 while commercetools answers ${status}, so the queue sends it again`, async () => {
      const { fake, counter } = project()
      fake.failOrderReads(failing(status, code))

      await assert.rejects(
        route(counter).receive(message()),
        ServiceUnavailableException
      )
    })
  }

  it('warns once of bodies that are no order notification, as from a misconfigured queue, and takes them', async () => {
    const { fake, counter } = project()
    const warned = mock.method(Logger.prototype, 'warn', () => undefined)
    try {
      const orders = route(counter)
      await orders.receive({})
      await orders.receive({ detail: message() })
      await orders.receive(message({ type: 'OrderStateChanged' }))

      assert.equal(warned.mock.callCount(), 1)
      assert.equal(fake.calls.orderReads, 0)
    } finally {
      warned.mock.restore()
    }
  })

  it('logs a refusal no later delivery gets past, and takes the message', async () => {
    const { fake, counter } = project()
    fake.failOrderReads(failing(403, 'insufficient_scope'))
    const logged = mock.method(Logger.prototype, 'error', () => undefined)
    try {
      await route(counter).receive(message())

      assert.equal(logged.mock.callCount(), 1)
    } finally {
      logged.mock.restore()
    }
  })
})
