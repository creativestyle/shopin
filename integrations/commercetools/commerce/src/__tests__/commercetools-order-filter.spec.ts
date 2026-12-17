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

function createService(total = 0) {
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
                total,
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
    {} as never,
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
  it('answers an offset commercetools cannot query with an empty page and the filtered total', async () => {
    const { calls, getOrders } = createService(23)

    const page = await getOrders({ limit: 20, offset: 10_020, status: 'Open' })

    assert.deepEqual(page, { orders: [], total: 23, offset: 10_020, limit: 20 })
    assert.equal(calls.length, 1)
    assert.equal(calls[0]?.offset, undefined)
    assert.equal(calls[0]?.limit, 1)
    assert.match(String(calls[0]?.where), /orderState in \("Open"\)/)
  })

  it('reports only the orders pages can reach, so the last page starts at an offset commercetools takes', async () => {
    const { getOrders } = createService(15_000)

    const first = await getOrders({ limit: 20, offset: 0 })
    const past = await getOrders({ limit: 20, offset: 14_980 })

    assert.equal(first.total, 10_020)
    assert.equal(past.total, 10_020)
    // the last page, 501, starts at offset 10,000
    assert.equal((Math.ceil(first.total / 20) - 1) * 20, 10_000)
  })

  it('still queries the page at the highest offset commercetools takes', async () => {
    const { calls, getOrders } = createService()

    await getOrders({ limit: 20, offset: 10_000 })

    assert.equal(calls[0]?.offset, 10_000)
  })

  it('sends no where without a filter, and keeps sort, page and expand', async () => {
    const { calls, getOrders } = createService()

    await getOrders({ limit: 5, offset: 10 })

    const [queryArgs] = calls
    assert.equal(queryArgs?.where, undefined)
    assert.partialDeepStrictEqual(queryArgs, {
      sort: ['createdAt desc'],
      limit: 5,
      offset: 10,
      expand: [
        'lineItems[*].variant',
        'shippingInfo.shippingMethod',
        'shipping[*].shippingInfo.shippingMethod',
      ],
    })
  })

  it('combines the order number and the status into one where on the own orders', async () => {
    const { calls, getOrders } = createService()

    await getOrders({ orderNumber: '1001', status: 'Shipped', limit: 5 })

    assert.deepEqual(calls[0], {
      expand: [
        'lineItems[*].variant',
        'shippingInfo.shippingMethod',
        'shipping[*].shippingInfo.shippingMethod',
      ],
      sort: ['createdAt desc'],
      limit: 5,
      offset: 0,
      where:
        'orderNumber = "1001" and (orderState not in ("Cancelled", "Complete") and shipmentState in ("Shipped"))',
    })
    assert.doesNotMatch(String(calls[0]?.where), /createdAt/)
  })

  it('lists only orders with a return, with the other filters or alone', async () => {
    const { calls, getOrders } = createService()

    await getOrders({ withReturns: true })
    await getOrders({ orderNumber: '1001', withReturns: true })
    await getOrders({ withReturns: false })

    assert.deepEqual(
      calls.map((call) => call.where),
      [
        'returnInfo(items(lineItemId is defined))',
        'orderNumber = "1001" and returnInfo(items(lineItemId is defined))',
        undefined,
      ]
    )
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
