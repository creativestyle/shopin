import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { ConflictException, NotFoundException } from '@nestjs/common'
import { OrderResponseSchema } from '@core/contracts/order/order'
import { mapOrderToResponse } from '../mappers/order'
import { OrderApiResponseSchema } from '../schemas/order'
import { OrderService } from '../services/order.service'

const money = { centAmount: 1000, currencyCode: 'EUR', fractionDigits: 2 }

const line = (id: string, quantity: number) => ({
  id,
  productId: `product-${id}`,
  quantity,
  name: { 'en-US': `Product ${id}` },
  totalPrice: money,
  price: { value: { ...money, type: 'centPrecision' } },
})

const rawOrder = (returnInfo?: unknown[]) => ({
  id: 'order-1',
  version: 4,
  orderNumber: '1001',
  createdAt: '2026-01-01T00:00:00.000Z',
  orderState: 'Confirmed',
  shipmentState: 'Delivered',
  totalPrice: { centAmount: 3000, currencyCode: 'EUR', fractionDigits: 2 },
  lineItems: [line('line-1', 1), line('line-2', 2)],
  returnInfo,
})

const returnItem = (
  id: string,
  states: { shipmentState: string; paymentState?: string },
  rest: Record<string, unknown> = {}
) => ({
  type: 'LineItemReturnItem',
  id,
  lineItemId: 'line-2',
  quantity: 1,
  comment: 'doesNotFit',
  createdAt: '2026-01-10T00:00:00.000Z',
  ...states,
  ...rest,
})

const mapped = (returnInfo?: unknown[]) =>
  OrderResponseSchema.parse(
    mapOrderToResponse(
      OrderApiResponseSchema.parse(rawOrder(returnInfo)),
      'en-US'
    )
  )

describe('mapOrderToResponse returnItems', () => {
  it('has none when nothing was returned', () => {
    assert.deepEqual(mapped().returnItems, [])
    assert.deepEqual(mapped([]).returnItems, [])
  })

  it('reads each item’s status from its shipment and payment state', () => {
    const { returnItems } = mapped([
      {
        items: [
          returnItem('r-1', {
            shipmentState: 'Advised',
            paymentState: 'Initial',
          }),
          returnItem('r-2', {
            shipmentState: 'Returned',
            paymentState: 'Initial',
          }),
          returnItem('r-3', { shipmentState: 'BackInStock' }),
          returnItem('r-4', {
            shipmentState: 'Unusable',
            paymentState: 'NonRefundable',
          }),
        ],
      },
      {
        items: [
          returnItem('r-5', {
            shipmentState: 'BackInStock',
            paymentState: 'Refunded',
          }),
          returnItem('r-6', {
            shipmentState: 'Unusable',
            paymentState: 'NotRefunded',
          }),
        ],
      },
    ])

    assert.deepEqual(
      returnItems.map((item) => [item.id, item.status]),
      [
        ['r-1', 'requested'],
        ['r-2', 'received'],
        ['r-3', 'received'],
        ['r-4', 'received'],
        ['r-5', 'refunded'],
        ['r-6', 'notRefunded'],
      ]
    )
    assert.deepEqual(returnItems[0], {
      id: 'r-1',
      lineItemId: 'line-2',
      quantity: 1,
      reason: 'doesNotFit',
      status: 'requested',
      createdAt: '2026-01-10T00:00:00.000Z',
    })
  })

  it('keeps no reason the storefront does not know and leaves out custom lines', () => {
    const { returnItems } = mapped([
      {
        items: [
          returnItem(
            'r-1',
            { shipmentState: 'Advised' },
            { comment: 'Called support' }
          ),
          returnItem(
            'r-2',
            { shipmentState: 'Advised' },
            {
              type: 'CustomLineItemReturnItem',
              lineItemId: undefined,
              customLineItemId: 'c-1',
            }
          ),
        ],
      },
    ])

    assert.deepEqual(
      returnItems.map((item) => [item.id, item.reason]),
      [['r-1', undefined]]
    )
  })
})

const httpError = (statusCode: number) =>
  Object.assign(new Error(`HTTP ${statusCode}`), { statusCode })

/** The customer's read (`me().orders()`) and the project's write (`orders().withId().post()`) */
function createService({
  read = async (): Promise<unknown> => rawOrder(),
  write = async (): Promise<unknown> =>
    rawOrder([{ items: [returnItem('r-1', { shipmentState: 'Advised' })] }]),
} = {}) {
  const meGet = mock.fn(() => ({
    execute: async () => ({ body: await read() }),
  }))
  const post = mock.fn<(request: unknown) => unknown>(() => ({
    execute: async () => ({ body: await write() }),
  }))
  const withId = mock.fn<(key: unknown) => unknown>(() => ({ post }))
  const userClient = {
    me: () => ({ orders: () => ({ withId: () => ({ get: meGet }) }) }),
  }
  const inStore = mock.fn<(store: unknown) => unknown>(() => ({
    orders: () => ({ withId }),
  }))
  const serverClient = {
    orders: () => ({ withId }),
    inStoreKeyWithStoreKeyValue: inStore,
  }
  const service = new OrderService(
    { getClient: async () => userClient } as never,
    { getClient: () => serverClient } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return { service, meGet, post, withId, inStore }
}

const request = {
  items: [{ lineItemId: 'line-2', quantity: 1 }],
  reason: 'doesNotFit' as const,
}

describe('commercetools OrderService.createReturn', () => {
  it('reads the order as the customer’s, then adds the items as one return, Advised, at the version given', async () => {
    const { service, meGet, post, withId } = createService()

    const order = await service.createReturn('order-1', 4, request)

    assert.equal(meGet.mock.callCount(), 1)
    assert.deepEqual(withId.mock.calls[0]?.arguments[0], { ID: 'order-1' })
    const { body } = post.mock.calls[0]?.arguments[0] as {
      body: { version: number; actions: { action: string; items: unknown[] }[] }
    }
    assert.equal(body.version, 4)
    assert.equal(body.actions.length, 1)
    assert.equal(body.actions[0]?.action, 'addReturnInfo')
    assert.deepEqual(body.actions[0]?.items, [
      {
        lineItemId: 'line-2',
        quantity: 1,
        comment: 'doesNotFit',
        shipmentState: 'Advised',
      },
    ])
    assert.equal(order.returnItems[0]?.status, 'requested')
  })

  it("adds the return in the order's own Store, whatever the language; in none for an order without one", async () => {
    const german = createService({
      read: async () => ({
        ...rawOrder(),
        store: { typeId: 'store', key: 'eu-store' },
      }),
    })
    const old = createService()

    await german.service.createReturn('order-1', 4, request)
    await old.service.createReturn('order-1', 4, request)

    assert.deepEqual(
      german.inStore.mock.calls.map((c) => c.arguments),
      [[{ storeKey: 'eu-store' }]]
    )
    assert.equal(old.inStore.mock.callCount(), 0)
    assert.equal(old.post.mock.callCount(), 1)
  })

  it('writes nothing to an order the customer cannot read', async () => {
    const { service, post } = createService({
      read: async () => {
        throw httpError(404)
      },
    })

    await assert.rejects(
      service.createReturn('order-1', 4, request),
      NotFoundException
    )
    assert.equal(post.mock.callCount(), 0)
  })

  it('answers a conflict when the order changed since the version given', async () => {
    const { service } = createService({
      write: async () => {
        throw httpError(409)
      },
    })

    await assert.rejects(
      service.createReturn('order-1', 4, request),
      ConflictException
    )
  })
})
