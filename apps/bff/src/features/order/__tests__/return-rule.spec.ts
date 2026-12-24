import type {
  DeliveryResponse,
  OrderResponse,
} from '@core/contracts/order/order'
import type {
  ReturnItemResponse,
  ReturnsSettings,
} from '@core/contracts/order/return'
import {
  checkReturn,
  returnCost,
  returnOptions,
  returnLastDay,
  returnWindowEnd,
} from '../return-rule'

const NOW = new Date('2026-03-01T12:00:00.000Z')
const DAY_MS = 24 * 60 * 60 * 1000
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * DAY_MS).toISOString()

const settings: ReturnsSettings = {
  enabled: true,
  windowDays: 14,
  cost: { EUR: 495, USD: 0 },
}

const price = { regularPriceInCents: 1000, currency: 'EUR' }

const delivery = (
  id: string,
  createdAt: string,
  items: [string, number][]
): DeliveryResponse => ({
  id,
  createdAt,
  items: items.map(([lineItemId, quantity]) => ({ lineItemId, quantity })),
  parcels: [],
})

const returned = (
  lineItemId: string,
  quantity: number,
  createdAt = daysAgo(1)
): ReturnItemResponse => ({
  id: `r-${lineItemId}-${quantity}-${createdAt}`,
  lineItemId,
  quantity,
  status: 'requested',
  createdAt,
})

function order(
  deliveries: DeliveryResponse[],
  returnItems: ReturnItemResponse[] = [],
  rest: Partial<OrderResponse> = {}
): OrderResponse {
  return {
    id: 'order-1',
    version: 3,
    orderNumber: '1001',
    createdAt: daysAgo(30),
    orderState: 'Delivered',
    lineItems: ['line-1', 'line-2', 'line-3'].map((id) => ({
      id,
      productId: `p-${id}`,
      name: id,
      quantity: 3,
      price,
      total: price,
    })),
    subtotal: price,
    grandTotal: price,
    currency: 'EUR',
    itemCount: 9,
    deliveries,
    returnItems,
    ...rest,
  }
}

const lines = (o: OrderResponse) =>
  Object.fromEntries(
    (returnOptions(o, settings, NOW)?.lines ?? []).map((l) => [
      l.lineItemId,
      l.returnableQuantity,
    ])
  )

describe('an order shipped to several addresses', () => {
  // line-1: 2 delivered home, 1 delivered to the gift address
  const o = order([
    {
      ...delivery('d-home', daysAgo(2), [
        ['line-1', 2],
        ['line-2', 1],
      ]),
      shippingKey: 'home',
    },
    { ...delivery('d-gift', daysAgo(3), [['line-1', 1]]), shippingKey: 'gift' },
  ])

  it('can return what each address received, a line over several adding up', () => {
    expect(lines(o)).toEqual({ 'line-1': 3, 'line-2': 1 })
    expect(
      checkReturn(
        o,
        {
          items: [
            { lineItemId: 'line-1', quantity: 3 },
            { lineItemId: 'line-2', quantity: 1 },
          ],
          reason: 'damaged',
        },
        settings.windowDays,
        NOW
      )
    ).toBeUndefined()
  })
})

describe('the return window', () => {
  it('has its last day the setting’s days after the delivery', () => {
    expect(returnLastDay('2026-02-01T10:00:00.000Z', 14)).toBe('2026-02-15')
    expect(returnLastDay('2026-02-01T23:30:00.000Z', 14)).toBe('2026-02-15')
  })

  it('closes once the last day has ended everywhere on earth', () => {
    expect(returnWindowEnd('2026-02-15').toISOString()).toBe(
      '2026-02-16T12:00:00.000Z'
    )
  })

  it('stays open all of its last day, whatever the hour of the delivery', () => {
    const delivered = order([
      delivery('d-1', '2026-02-15T09:00:00.000Z', [['line-1', 1]]),
    ])
    const open = (now: string) =>
      returnOptions(delivered, settings, new Date(now))?.lines[0]
    // The last day is 1 March: late that evening in Los Angeles, then past its end in the last zone
    expect(open('2026-03-02T07:59:00.000Z')).toEqual(
      expect.objectContaining({
        returnUntil: '2026-03-01',
        windowOpen: true,
        returnableQuantity: 1,
      })
    )
    expect(open('2026-03-02T12:00:00.000Z')).toEqual(
      expect.objectContaining({ windowOpen: false, returnableQuantity: 0 })
    )
  })
})

describe('returnable quantity per line', () => {
  it('has no line without a delivery', () => {
    expect(returnOptions(order([]), settings, NOW)?.lines).toEqual([])
  })

  it('is what one delivery brought', () => {
    expect(
      lines(
        order([
          delivery('d-1', daysAgo(2), [
            ['line-1', 3],
            ['line-2', 1],
          ]),
        ])
      )
    ).toEqual({ 'line-1': 3, 'line-2': 1 })
  })

  it('adds up a line over several deliveries', () => {
    expect(
      lines(
        order([
          delivery('d-1', daysAgo(5), [['line-1', 2]]),
          delivery('d-2', daysAgo(2), [
            ['line-1', 1],
            ['line-2', 2],
          ]),
        ])
      )
    ).toEqual({ 'line-1': 3, 'line-2': 2 })
  })

  it('is delivered minus already returned, whatever the return’s status', () => {
    const o = order(
      [
        delivery('d-1', daysAgo(2), [
          ['line-1', 3],
          ['line-2', 1],
        ]),
      ],
      [
        returned('line-1', 1),
        { ...returned('line-1', 1), id: 'r-2', status: 'refunded' },
        returned('line-2', 1),
      ]
    )
    expect(lines(o)).toEqual({ 'line-1': 1, 'line-2': 0 })
  })

  it('is 0 for a delivery past its window, and counts only deliveries still in theirs', () => {
    const o = order([
      delivery('d-1', daysAgo(20), [
        ['line-1', 2],
        ['line-2', 1],
      ]),
      delivery('d-2', daysAgo(3), [['line-1', 1]]),
    ])
    expect(lines(o)).toEqual({ 'line-1': 1, 'line-2': 0 })
  })

  // d-1's window (last day 6 days ago) was open 10 days ago, closed 1 day ago
  const split = [
    delivery('d-1', daysAgo(20), [['line-1', 2]]),
    delivery('d-2', daysAgo(3), [['line-1', 2]]),
  ]

  it('takes a return made while a closed delivery was in its window from that delivery', () => {
    expect(lines(order(split, [returned('line-1', 2, daysAgo(10))]))).toEqual({
      'line-1': 2,
    })
  })

  it('takes a return made after a delivery’s window closed from the deliveries still open', () => {
    const o = order(split, [returned('line-1', 2, daysAgo(1))])

    expect(lines(o)).toEqual({ 'line-1': 0 })
    expect(
      checkReturn(
        o,
        { items: [{ lineItemId: 'line-1', quantity: 1 }], reason: 'damaged' },
        settings.windowDays,
        NOW
      )
    ).toBe('RETURN_QUANTITY_EXCEEDED')
  })

  it('never takes a return from a delivery recorded after it, even one whose window has closed since', () => {
    // Windows: d-1 closed 11 days ago, d-2 closed 4 days ago, d-3 open
    const o = order(
      [
        delivery('d-1', daysAgo(25), [['line-1', 1]]),
        delivery('d-2', daysAgo(18), [['line-1', 1]]),
        delivery('d-3', daysAgo(2), [['line-1', 1]]),
      ],
      [returned('line-1', 1, daysAgo(24)), returned('line-1', 1, daysAgo(20))]
    )
    // The second return predates d-2, so it cannot have come from it: it used up d-3
    expect(lines(o)).toEqual({ 'line-1': 0 })
  })

  it('names the window end of the line’s latest delivery', () => {
    const o = order([
      delivery('d-1', daysAgo(5), [['line-1', 1]]),
      delivery('d-2', daysAgo(2), [['line-1', 1]]),
    ])
    expect(returnOptions(o, settings, NOW)?.lines[0]?.returnUntil).toBe(
      returnLastDay(daysAgo(2), 14)
    )
  })
})

describe('returnCost', () => {
  it('is the currency’s cost', () => {
    expect(returnCost(settings, 'EUR')).toEqual({
      regularPriceInCents: 495,
      currency: 'EUR',
      fractionDigits: 2,
    })
    expect(returnCost(settings, 'USD')).toEqual({
      regularPriceInCents: 0,
      currency: 'USD',
      fractionDigits: 2,
    })
  })

  it.each([
    ['HUF', 50000, 2],
    ['JPY', 500, 0],
  ])('carries the minor units of %s', (currency, amount, fractionDigits) => {
    expect(
      returnCost({ ...settings, cost: { [currency]: amount } }, currency)
    ).toEqual({ regularPriceInCents: amount, currency, fractionDigits })
  })

  it('is none for a currency without a cost', () => {
    expect(returnCost(settings, 'GBP')).toBeUndefined()
  })

  it('is the currency’s whatever the shipping country, as the product page promises', () => {
    const o = order([delivery('d-1', daysAgo(2), [['line-1', 1]])], [], {
      shippingAddress: { country: 'CH' },
    })
    expect(returnOptions(o, settings, NOW)?.cost).toEqual(
      returnCost(settings, 'EUR')
    )
  })
})

describe('returnOptions', () => {
  const delivered = order([delivery('d-1', daysAgo(2), [['line-1', 1]])])

  it('are none while returns are off', () => {
    expect(returnOptions(delivered, undefined, NOW)).toBeUndefined()
    expect(
      returnOptions(delivered, { ...settings, enabled: false }, NOW)
    ).toBeUndefined()
  })

  it('are none for an order not delivered', () => {
    expect(
      returnOptions({ ...delivered, orderState: 'Shipped' }, settings, NOW)
    ).toBeUndefined()
  })

  it('are there for a completed order too', () => {
    expect(
      returnOptions({ ...delivered, orderState: 'Complete' }, settings, NOW)
        ?.lines
    ).toEqual([expect.objectContaining({ returnableQuantity: 1 })])
  })

  it('give the window in days', () => {
    expect(returnOptions(delivered, settings, NOW)?.windowDays).toBe(14)
  })
})

describe('checkReturn', () => {
  const o = order(
    [
      delivery('d-1', daysAgo(20), [['line-3', 1]]),
      delivery('d-2', daysAgo(2), [['line-1', 2]]),
    ],
    [returned('line-1', 1)]
  )
  const check = (items: [string, number][], target = o) =>
    checkReturn(
      target,
      {
        items: items.map(([lineItemId, quantity]) => ({
          lineItemId,
          quantity,
        })),
        reason: 'damaged',
      },
      settings.windowDays,
      NOW
    )

  it('accepts what was delivered and is not returned yet', () => {
    expect(check([['line-1', 1]])).toBeUndefined()
  })

  it('refuses more than the returnable quantity', () => {
    expect(check([['line-1', 2]])).toBe('RETURN_QUANTITY_EXCEEDED')
  })

  it('refuses a line that was not delivered, or not in this order', () => {
    expect(check([['line-2', 1]])).toBe('RETURN_NOT_DELIVERED')
    expect(check([['no-such-line', 1]])).toBe('RETURN_NOT_DELIVERED')
  })

  it('refuses a line whose window has closed', () => {
    expect(check([['line-3', 1]])).toBe('RETURN_WINDOW_CLOSED')
  })

  it('refuses an order not delivered', () => {
    expect(check([['line-1', 1]], { ...o, orderState: 'Shipped' })).toBe(
      'RETURN_NOT_DELIVERED'
    )
  })

  it('accepts a completed order', () => {
    expect(
      check([['line-1', 1]], { ...o, orderState: 'Complete' })
    ).toBeUndefined()
  })
})
