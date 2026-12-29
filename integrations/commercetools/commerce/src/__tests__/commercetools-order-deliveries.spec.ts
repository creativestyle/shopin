import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  OrderResponseSchema,
  ParcelResponseSchema,
} from '@core/contracts/order/order'
import { mapOrderToResponse } from '../mappers/order'
import { OrderApiResponseSchema } from '../schemas/order'

const line = (id: string, quantity: number) => ({
  id,
  productId: `product-${id}`,
  quantity,
  name: { 'en-US': `Product ${id}` },
  totalPrice: { centAmount: 1000, currencyCode: 'EUR', fractionDigits: 2 },
  price: {
    value: {
      centAmount: 1000,
      currencyCode: 'EUR',
      fractionDigits: 2,
      type: 'centPrecision',
    },
  },
})

function orderWith(deliveries?: unknown[]) {
  const order = OrderApiResponseSchema.parse({
    id: 'order-1',
    version: 1,
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    orderState: 'Confirmed',
    totalPrice: { centAmount: 3000, currencyCode: 'EUR', fractionDigits: 2 },
    lineItems: [line('line-1', 1), line('line-2', 2)],
    shippingInfo: {
      shippingMethodName: 'Standard',
      price: { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 },
      deliveries,
    },
  })
  return OrderResponseSchema.parse(mapOrderToResponse(order, 'en-US'))
}

const delivery = (
  id: string,
  items: unknown[],
  parcels: unknown[] = [],
  createdAt = '2026-01-02T00:00:00.000Z'
) => ({
  id,
  createdAt,
  items,
  parcels,
})

const parcel = (id: string, trackingData?: Record<string, unknown>) => ({
  id,
  createdAt: '2026-01-02T00:00:00.000Z',
  trackingData,
})

describe('mapOrderToResponse deliveries', () => {
  it('has none when the order has no delivery', () => {
    assert.deepEqual(orderWith().deliveries, [])
    assert.deepEqual(orderWith([]).deliveries, [])
  })

  it('keeps one delivery with all its items', () => {
    const { deliveries } = orderWith([
      delivery('d-1', [
        { id: 'line-1', quantity: 1 },
        { id: 'line-2', quantity: 2 },
      ]),
    ])

    assert.deepEqual(deliveries, [
      {
        id: 'd-1',
        createdAt: '2026-01-02T00:00:00.000Z',
        items: [
          { lineItemId: 'line-1', quantity: 1 },
          { lineItemId: 'line-2', quantity: 2 },
        ],
        parcels: [],
      },
    ])
  })

  it('groups items by delivery, a line split over several', () => {
    const { deliveries } = orderWith([
      delivery('d-1', [
        { id: 'line-1', quantity: 1 },
        { id: 'line-2', quantity: 1 },
      ]),
      delivery('d-2', [{ id: 'line-2', quantity: 1 }]),
    ])

    assert.deepEqual(
      deliveries.map((d) => [d.id, d.items]),
      [
        [
          'd-1',
          [
            { lineItemId: 'line-1', quantity: 1 },
            { lineItemId: 'line-2', quantity: 1 },
          ],
        ],
        ['d-2', [{ lineItemId: 'line-2', quantity: 1 }]],
      ]
    )
  })

  it('leaves out items that are not order lines or have no quantity', () => {
    const { deliveries } = orderWith([
      delivery('d-1', [
        { id: 'line-1', quantity: 1 },
        { id: 'custom-line', quantity: 1 },
        { id: 'line-2', quantity: 0 },
      ]),
    ])

    assert.deepEqual(deliveries[0].items, [
      { lineItemId: 'line-1', quantity: 1 },
    ])
  })

  it('keeps parcels with and without tracking data', () => {
    const { deliveries } = orderWith([
      delivery(
        'd-1',
        [{ id: 'line-1', quantity: 1 }],
        [
          parcel('p-1', { trackingId: '00340434', carrier: 'DHL' }),
          parcel('p-2'),
          parcel('p-3', { carrier: 'DHL' }),
        ]
      ),
    ])

    assert.deepEqual(deliveries[0].parcels, [
      {
        id: 'p-1',
        trackingNumber: '00340434',
        carrier: 'DHL',
        trackingUrl:
          'https://www.dhl.com/global-en/home/tracking/tracking-parcel.html?submit=1&tracking-id=00340434',
      },
      {
        id: 'p-2',
        trackingNumber: undefined,
        carrier: undefined,
        trackingUrl: undefined,
      },
      {
        id: 'p-3',
        trackingNumber: undefined,
        carrier: 'DHL',
        trackingUrl: undefined,
      },
    ])
  })

  it('builds a tracking link only for a carrier with a URL pattern', () => {
    const { deliveries } = orderWith([
      delivery(
        'd-1',
        [{ id: 'line-1', quantity: 1 }],
        [
          parcel('p-1', { trackingId: '1Z 99/9', carrier: ' ups ' }),
          parcel('p-2', { trackingId: 'LC123', carrier: 'Local Courier' }),
          parcel('p-3', { trackingId: 'NC1' }),
        ]
      ),
    ])

    assert.deepEqual(
      deliveries[0].parcels.map((p) => p.trackingUrl),
      ['https://www.ups.com/track?tracknum=1Z%2099%2F9', undefined, undefined]
    )
    assert.equal(deliveries[0].parcels[1].trackingNumber, 'LC123')
  })

  it('leaves out return parcels', () => {
    const { deliveries } = orderWith([
      delivery(
        'd-1',
        [{ id: 'line-1', quantity: 1 }],
        [
          parcel('p-1', { trackingId: 'OUT1', carrier: 'DHL' }),
          parcel('p-2', { trackingId: 'RET1', carrier: 'DHL', isReturn: true }),
        ]
      ),
    ])

    assert.deepEqual(
      deliveries[0].parcels.map((p) => p.id),
      ['p-1']
    )
  })
})

const BERLIN = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
}

const shipping = (key: string, city: string, deliveries: unknown[]) => ({
  shippingKey: key,
  shippingInfo: {
    shippingMethodName: 'Standard',
    price: { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 },
    shippingMethod: { typeId: 'shipping-method', id: 'standard' },
    deliveries,
  },
  shippingAddress: { ...BERLIN, city, key },
})

/** A `Multiple` order of line-1 and line-2 with `entries` as its methods and addresses. */
function multipleOrder(entries: unknown[]) {
  const order = OrderApiResponseSchema.parse({
    id: 'order-1',
    version: 1,
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    orderState: 'Confirmed',
    shippingMode: 'Multiple',
    totalPrice: { centAmount: 3000, currencyCode: 'EUR', fractionDigits: 2 },
    lineItems: [line('line-1', 1), line('line-2', 2)],
    shipping: entries,
  })
  return OrderResponseSchema.parse(mapOrderToResponse(order, 'en-US'))
}

describe('mapOrderToResponse deliveries of an order shipped to several addresses', () => {
  it('maps the deliveries of every address, each keyed by its address', () => {
    const order = multipleOrder([
      shipping('home', 'Berlin', [
        delivery(
          'd-home',
          [
            { id: 'line-1', quantity: 1 },
            { id: 'line-2', quantity: 1 },
          ],
          [parcel('p-1', { trackingId: '00340434', carrier: 'DHL' })]
        ),
      ]),
      shipping('gift', 'Hamburg', [
        delivery(
          'd-gift',
          [{ id: 'line-2', quantity: 1 }],
          [parcel('p-2', { trackingId: 'GIFT1', carrier: 'UPS' })]
        ),
      ]),
    ])

    assert.deepEqual(
      order.shippingSplit?.map(({ key }) => key),
      ['home', 'gift']
    )
    assert.deepEqual(
      order.deliveries.map(({ id, shippingKey, items, parcels }) => [
        id,
        shippingKey,
        items,
        parcels.map((p) => p.trackingNumber),
      ]),
      [
        [
          'd-home',
          'home',
          [
            { lineItemId: 'line-1', quantity: 1 },
            { lineItemId: 'line-2', quantity: 1 },
          ],
          ['00340434'],
        ],
        ['d-gift', 'gift', [{ lineItemId: 'line-2', quantity: 1 }], ['GIFT1']],
      ]
    )
  })

  it('lists the deliveries of all addresses in the order they were made', () => {
    const order = multipleOrder([
      shipping('home', 'Berlin', [
        delivery(
          'd-home',
          [{ id: 'line-1', quantity: 1 }],
          [],
          '2026-01-05T00:00:00.000Z'
        ),
      ]),
      shipping('gift', 'Hamburg', [
        delivery(
          'd-gift-1',
          [{ id: 'line-2', quantity: 1 }],
          [],
          '2026-01-02T00:00:00.000Z'
        ),
        delivery(
          'd-gift-2',
          [{ id: 'line-2', quantity: 1 }],
          [],
          '2026-01-07T00:00:00.000Z'
        ),
      ]),
    ])

    assert.deepEqual(
      order.deliveries.map(({ id, shippingKey }) => [id, shippingKey]),
      [
        ['d-gift-1', 'gift'],
        ['d-home', 'home'],
        ['d-gift-2', 'gift'],
      ]
    )
  })

  it('maps the deliveries of an order sent to its one address, with no key', () => {
    const order = multipleOrder([
      shipping('_single', 'Berlin', [
        delivery('d-1', [
          { id: 'line-1', quantity: 1 },
          { id: 'line-2', quantity: 2 },
        ]),
      ]),
    ])

    assert.equal(order.shippingSplit, undefined)
    assert.deepEqual(
      order.deliveries.map(({ id, shippingKey }) => [id, shippingKey]),
      [['d-1', undefined]]
    )
  })

  it('has none while no address has shipped', () => {
    assert.deepEqual(
      multipleOrder([
        shipping('home', 'Berlin', []),
        shipping('gift', 'Hamburg', []),
      ]).deliveries,
      []
    )
  })
})

describe('ParcelResponseSchema trackingUrl', () => {
  const parcelWith = (trackingUrl: string) =>
    ParcelResponseSchema.safeParse({ id: 'p-1', trackingUrl }).success

  it('takes a web link', () => {
    assert.equal(parcelWith('https://carrier.example/track?id=1'), true)
  })

  it('refuses a script or data link', () => {
    assert.equal(parcelWith('javascript:alert(1)'), false)
    assert.equal(parcelWith('data:text/html,<script>alert(1)</script>'), false)
  })
})
