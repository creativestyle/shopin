// The order detail route on the built BFF with mock commerce, psp and auth: each delivery with its items and parcels,
// once the mock's back-office hook has shipped the order.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

process.env.MOCK_COMMERCE_TEST_HOOKS = 'true'
const { cases: CASES, server } = await nestApp()

const address = (city) => ({
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city,
  country: 'DE',
  email: 'ada@example.com',
})

/**
 * A signed-in shopper's paid order of one each of `productIds`, shipped in `deliveries` if given; its detail. With
 * `split`, the cart first goes to several addresses: `split(lines)` gives the shipping-split request.
 */
async function orderOf(productIds, deliveries, split) {
  const { send } = browser(server)
  const email = `deliveries-${randomBytes(4).toString('hex')}@example.com`
  const password = 'Secret123!'
  const { body } = await send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password,
    acceptTerms: true,
  })
  await send('post', '/bff/auth/confirm-email', { tokenValue: body.emailToken })
  await send('post', '/bff/auth/login', { email, password })
  let cart
  for (const productId of productIds) {
    cart = await send('post', '/bff/cart/items', { productId })
  }
  if (split) {
    const body = split(cart.body.lineItems)
    const splitCart = await send('put', '/bff/cart/shipping-split', body)
    assert.equal(splitCart.status, 200, JSON.stringify(splitCart.body))
    for (const { key } of body.shipping) {
      await send('put', '/bff/cart/shipping-split/method', {
        key,
        shippingMethodId: 'standard',
      })
    }
  }
  await send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  const started = await send('post', '/bff/payment/initiate', {})
  const paymentId = started.body.paymentLink.split('/').pop()
  const paid = await send('post', '/bff/payment/return', {
    paymentId,
    params: { result: 'paid' },
  })
  if (deliveries) {
    const ship = await request(server())
      .post(`/bff/mock-commerce/orders/${paid.body.orderId}/ship`)
      .send({ deliveries })
    assert.equal(ship.status, 204, JSON.stringify(ship.body))
  }
  const order = await send('get', `/bff/order/${paid.body.orderId}`)
  assert.equal(order.status, 200, JSON.stringify(order.body))
  return order.body
}

const lineIds = (order) => order.lineItems.map((line) => line.id)

test('an order not shipped yet returns an empty list', CASES, async () => {
  const order = await orderOf(['p-1', 'p-2'])

  assert.equal(order.orderState, 'Open')
  assert.deepEqual(order.deliveries, [])
})

test(
  'an order with one delivery returns all its items and a tracked parcel',
  CASES,
  async () => {
    const order = await orderOf(['p-1', 'p-2'], 1)

    assert.equal(order.orderState, 'Shipped')
    assert.equal(order.deliveries.length, 1)
    const [delivery] = order.deliveries
    assert.deepEqual(
      delivery.items,
      order.lineItems.map((line) => ({
        lineItemId: line.id,
        quantity: line.quantity,
      }))
    )
    assert.equal(delivery.parcels.length, 1)
    assert.ok(delivery.parcels[0].trackingNumber)
    assert.match(delivery.parcels[0].trackingUrl, /^https:\/\//)
  }
)

test(
  'an order with several deliveries splits its items and keeps untracked parcels',
  CASES,
  async () => {
    const order = await orderOf(['p-1', 'p-2', 'p-3'], 2)

    assert.equal(order.deliveries.length, 2)
    const delivered = order.deliveries.flatMap((delivery) =>
      delivery.items.map((item) => item.lineItemId)
    )
    assert.deepEqual(delivered.sort(), lineIds(order).sort())
    const parcels = order.deliveries[1].parcels
    assert.ok(parcels.some((p) => p.trackingNumber && !p.trackingUrl))
    assert.ok(parcels.some((p) => !p.trackingNumber))
  }
)

test(
  'an order shipped to two addresses returns the deliveries and parcels of each address',
  CASES,
  async () => {
    const order = await orderOf(['p-1', 'p-2', 'p-3'], 1, (lines) => ({
      shipping: [
        {
          key: 'home',
          address: address('Berlin'),
          lines: lines.slice(0, 2).map(({ id }) => ({
            lineItemId: id,
            quantity: 1,
          })),
        },
        {
          key: 'gift',
          address: address('Hamburg'),
          lines: [{ lineItemId: lines[2].id, quantity: 1 }],
        },
      ],
    }))

    assert.deepEqual(
      order.shippingSplit.map(({ key, address }) => [key, address.city]),
      [
        ['home', 'Berlin'],
        ['gift', 'Hamburg'],
      ]
    )
    assert.deepEqual(
      order.deliveries.map(({ shippingKey, items }) => [
        shippingKey,
        items.map(({ lineItemId }) => lineItemId),
      ]),
      order.shippingSplit.map(({ key, lines }) => [
        key,
        lines.map(({ lineItemId }) => lineItemId),
      ])
    )
    for (const delivery of order.deliveries) {
      assert.equal(delivery.parcels.length, 1)
      assert.match(delivery.parcels[0].trackingUrl, /^https:\/\//)
    }
  }
)
