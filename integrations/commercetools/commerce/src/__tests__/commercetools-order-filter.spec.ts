import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { OrderStateSchema } from '@core/contracts/order/order'
import type { GetOrdersRequest } from '@core/contracts/order/order'
import {
  ORDER_STATE_CONDITIONS,
  OrderService,
  deriveOrderState,
  orderStatePredicate,
  type OrderStateCondition,
} from '..'

function createService() {
  const calls: Record<string, unknown>[] = []
  const client = {
    me: () => ({
      orders: () => ({
        get: ({ queryArgs }: { queryArgs: Record<string, unknown> }) => ({
          execute: async () => {
            calls.push(queryArgs)
            return {
              body: {
                results: [],
                total: 0,
                offset: queryArgs.offset,
                limit: queryArgs.limit,
              },
            }
          },
        }),
      }),
    }),
  }
  const service = new OrderService(
    { getClient: async () => client } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return {
    calls,
    getOrders: (request?: GetOrdersRequest) => service.getOrders(request),
  }
}

/** What commercetools does with the predicate `orderStatePredicate` renders from the condition. */
function matches(
  condition: OrderStateCondition,
  order: { orderState: string; shipmentState?: string }
): boolean {
  const field = (
    value: string | undefined,
    { in: included, notIn }: { in?: string[]; notIn?: string[] }
  ) =>
    (!included || (value !== undefined && included.includes(value))) &&
    (!notIn || value === undefined || !notIn.includes(value))
  return (
    field(order.orderState, condition.orderState) &&
    (!condition.shipmentState ||
      field(order.shipmentState, condition.shipmentState))
  )
}

const ORDER_STATES = ['Open', 'Confirmed', 'Complete', 'Cancelled']
const SHIPMENT_STATES = [
  undefined,
  'Shipped',
  'Delivered',
  'Ready',
  'Pending',
  'Delayed',
  'Partial',
  'Backorder',
]

describe('CommercetoolsOrderService order filters', () => {
  it('sends no where without a filter, and keeps sort, page and expand', async () => {
    const { calls, getOrders } = createService()

    await getOrders({ limit: 5, offset: 10 })

    const [queryArgs] = calls
    assert.equal(queryArgs?.where, undefined)
    assert.partialDeepStrictEqual(queryArgs, {
      sort: ['createdAt desc'],
      limit: 5,
      offset: 10,
      expand: ['lineItems[*].variant', 'shippingInfo.shippingMethod'],
    })
  })

  it('combines the order number and the status into one where on the own orders', async () => {
    const { calls, getOrders } = createService()

    await getOrders({ orderNumber: '1001', status: 'Shipped', limit: 5 })

    assert.deepEqual(calls[0], {
      expand: ['lineItems[*].variant', 'shippingInfo.shippingMethod'],
      sort: ['createdAt desc'],
      limit: 5,
      offset: 0,
      where:
        'orderNumber = "1001" and (orderState not in ("Cancelled", "Complete") and shipmentState in ("Shipped"))',
    })
    assert.doesNotMatch(String(calls[0]?.where), /createdAt/)
  })

  it('escapes the order number', async () => {
    const { calls, getOrders } = createService()

    await getOrders({ orderNumber: '1" or orderState = "Open\\' })

    assert.equal(
      calls[0]?.where,
      'orderNumber = "1\\" or orderState = \\"Open\\\\"'
    )
  })

  it('matches the id of an order without a number, which the list shows in its place', async () => {
    const { calls, getOrders } = createService()
    const id = '6f1c2e0a-3b4d-4c5e-8f9a-0b1c2d3e4f5a'

    await getOrders({ orderNumber: id.toUpperCase() })

    assert.equal(
      calls[0]?.where,
      `(orderNumber = "${id.toUpperCase()}" or (orderNumber is not defined and id = "${id}"))`
    )
  })

  it('answers an empty page for Confirmed, which it never shows, without asking commercetools', async () => {
    const { calls, getOrders } = createService()

    const result = await getOrders({ status: 'Confirmed', limit: 5, offset: 5 })

    assert.deepEqual(result, { orders: [], total: 0, offset: 5, limit: 5 })
    assert.equal(calls.length, 0)
  })

  it("selects each status's orders exactly as the mapper shows them", () => {
    for (const orderState of ORDER_STATES) {
      for (const shipmentState of SHIPMENT_STATES) {
        const shown = deriveOrderState(orderState, shipmentState)
        const selectedBy = OrderStateSchema.options.filter((status) => {
          const condition = ORDER_STATE_CONDITIONS[status]
          return condition && matches(condition, { orderState, shipmentState })
        })
        assert.deepEqual(
          selectedBy,
          shown === 'Confirmed' ? [] : [shown],
          `${orderState}/${shipmentState ?? '-'} is shown as ${shown}`
        )
      }
    }
  })

  it('renders an order without a shipment as not shipped', () => {
    assert.equal(
      orderStatePredicate(ORDER_STATE_CONDITIONS.Open!),
      'orderState in ("Open") and (shipmentState is not defined or shipmentState not in ("Shipped", "Delivered"))'
    )
  })
})
