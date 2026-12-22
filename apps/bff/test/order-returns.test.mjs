// The return route on the built BFF with mock commerce, psp and auth: a delivered order's items go back as requested,
// an order shipped to two addresses included; more than delivered, an item not delivered, a return past the window
// and another customer's order are refused; the order list filtered by returns lists only the orders with one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

process.env.MOCK_COMMERCE_TEST_HOOKS = 'true'
const { cases, server } = await nestApp()
const { returns } = createRequire(import.meta.url)('@config/shop').config
const CASES = returns?.enabled
  ? cases
  : { skip: 'the shop config turns returns off' }

/** A signed-in shopper's browser. */
async function customer() {
  const shopper = browser(server)
  const email = `returns-${randomBytes(4).toString('hex')}@example.com`
  const password = 'Secret123!'
  const { body } = await shopper.send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password,
    acceptTerms: true,
  })
  await shopper.send('post', '/bff/auth/confirm-email', {
    tokenValue: body.emailToken,
  })
  await shopper.send('post', '/bff/auth/login', { email, password })
  return shopper
}

const hook = async (path, body) => {
  const response = await request(server())
    .post(`/bff/mock-commerce/orders/${path}`)
    .send(body)
  assert.equal(response.status, 204, JSON.stringify(response.body))
}

const address = (city) => ({
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city,
  country: 'DE',
  email: 'ada@example.com',
})

/** Sends one p-1 and p-2 home and the other p-1 to a gift address, each with its delivery method. */
async function splitOver(shopper, lines) {
  const [p1, p2] = lines
  const shipping = [
    {
      key: 'home',
      address: address('Berlin'),
      lines: [
        { lineItemId: p1.id, quantity: 1 },
        { lineItemId: p2.id, quantity: 1 },
      ],
    },
    {
      key: 'gift',
      address: address('Hamburg'),
      lines: [{ lineItemId: p1.id, quantity: 1 }],
    },
  ]
  const split = await shopper.send('put', '/bff/cart/shipping-split', {
    shipping,
  })
  assert.equal(split.status, 200, JSON.stringify(split.body))
  for (const { key } of shipping) {
    await shopper.send('put', '/bff/cart/shipping-split/method', {
      key,
      shippingMethodId: 'standard',
    })
  }
}

/**
 * The shopper's paid order of p-1 twice and p-2 once, shipped and delivered `daysAgo` unless `shipOnly`; with `split`,
 * one p-1 goes to a second address.
 */
async function orderOf(
  shopper,
  { shipOnly = false, daysAgo = 0, split = false } = {}
) {
  await shopper.send('post', '/bff/cart/items', {
    productId: 'p-1',
    quantity: 2,
  })
  const cart = await shopper.send('post', '/bff/cart/items', {
    productId: 'p-2',
  })
  if (split) {
    await splitOver(shopper, cart.body.lineItems)
  }
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  const started = await shopper.send('post', '/bff/payment/initiate', {})
  const paymentId = started.body.paymentLink.split('/').pop()
  const paid = await shopper.send('post', '/bff/payment/return', {
    paymentId,
    params: { result: 'paid' },
  })
  const orderId = paid.body.orderId
  await hook(`${orderId}/ship`, { deliveries: 1 })
  if (!shipOnly) {
    await hook(`${orderId}/deliver`, { daysAgo })
  }
  const order = await shopper.send('get', `/bff/order/${orderId}`)
  assert.equal(order.status, 200, JSON.stringify(order.body))
  return order.body
}

const lineOf = (order, productId) =>
  order.lineItems.find((line) => line.productId === productId)

const returnOf = (shopper, order, items) =>
  shopper.send('post', `/bff/order/${order.id}/returns`, {
    items,
    reason: 'doesNotFit',
  })

test(
  'a delivered order shows its return terms, and returns an item as requested',
  CASES,
  async () => {
    const shopper = await customer()
    const order = await orderOf(shopper)
    const line = lineOf(order, 'p-1')

    assert.equal(order.returnOptions.windowDays, returns.windowDays)
    assert.equal(order.returnOptions.cost.currency, order.currency)
    assert.deepEqual(
      order.returnOptions.lines.find((l) => l.lineItemId === line.id)
        .returnableQuantity,
      2
    )

    const returned = await returnOf(shopper, order, [
      { lineItemId: line.id, quantity: 1 },
    ])

    assert.equal(returned.status, 200, JSON.stringify(returned.body))
    assert.deepEqual(
      returned.body.returnItems.map(
        ({ lineItemId, quantity, reason, status }) => ({
          lineItemId,
          quantity,
          reason,
          status,
        })
      ),
      [
        {
          lineItemId: line.id,
          quantity: 1,
          reason: 'doesNotFit',
          status: 'requested',
        },
      ]
    )
    const again = await shopper.send('get', `/bff/order/${order.id}`)
    assert.equal(
      again.body.returnOptions.lines.find((l) => l.lineItemId === line.id)
        .returnableQuantity,
      1
    )
  }
)

test(
  'an order shipped to two addresses returns what each address received',
  CASES,
  async () => {
    const shopper = await customer()
    const order = await orderOf(shopper, { split: true })
    const p1 = lineOf(order, 'p-1')
    const p2 = lineOf(order, 'p-2')

    assert.deepEqual(
      order.deliveries.map(({ shippingKey }) => shippingKey),
      ['home', 'gift']
    )
    assert.deepEqual(
      Object.fromEntries(
        order.returnOptions.lines.map((l) => [
          l.lineItemId,
          l.returnableQuantity,
        ])
      ),
      { [p1.id]: 2, [p2.id]: 1 }
    )

    const returned = await returnOf(shopper, order, [
      { lineItemId: p1.id, quantity: 2 },
      { lineItemId: p2.id, quantity: 1 },
    ])

    assert.equal(returned.status, 200, JSON.stringify(returned.body))
  }
)

test(
  'the order list filtered by returns lists only the orders with a return',
  CASES,
  async () => {
    const shopper = await customer()
    const kept = await orderOf(shopper)
    const order = await orderOf(shopper)
    await returnOf(shopper, order, [
      { lineItemId: lineOf(order, 'p-2').id, quantity: 1 },
    ])

    const listed = await shopper.send('get', '/bff/order?withReturns=true')
    assert.equal(listed.status, 200, JSON.stringify(listed.body))
    assert.deepEqual(
      [listed.body.orders.map(({ id }) => id), listed.body.total],
      [[order.id], 1]
    )
    const all = await shopper.send('get', '/bff/order?withReturns=false')
    assert.deepEqual(
      all.body.orders.map(({ id }) => id),
      [order.id, kept.id]
    )
  }
)

test(
  'more than the delivered quantity, counting what went back, answers 400',
  CASES,
  async () => {
    const shopper = await customer()
    const order = await orderOf(shopper)
    const line = lineOf(order, 'p-1')

    const tooMany = await returnOf(shopper, order, [
      { lineItemId: line.id, quantity: 3 },
    ])
    assert.equal(tooMany.status, 400)
    assert.equal(tooMany.body.code, 'RETURN_QUANTITY_EXCEEDED')

    await returnOf(shopper, order, [{ lineItemId: line.id, quantity: 2 }])
    const more = await returnOf(shopper, order, [
      { lineItemId: line.id, quantity: 1 },
    ])
    assert.equal(more.status, 400)
    assert.equal(more.body.code, 'RETURN_QUANTITY_EXCEEDED')
  }
)

test('an item not delivered answers 400', CASES, async () => {
  const shopper = await customer()
  const shipped = await orderOf(shopper, { shipOnly: true })
  assert.equal(shipped.returnOptions, undefined)

  const notYet = await returnOf(shopper, shipped, [
    { lineItemId: lineOf(shipped, 'p-1').id, quantity: 1 },
  ])
  assert.equal(notYet.status, 400)
  assert.equal(notYet.body.code, 'RETURN_NOT_DELIVERED')

  const delivered = await orderOf(shopper)
  const unknown = await returnOf(shopper, delivered, [
    { lineItemId: 'no-such-line', quantity: 1 },
  ])
  assert.equal(unknown.status, 400)
  assert.equal(unknown.body.code, 'RETURN_NOT_DELIVERED')
})

test('a return after the window answers 400', CASES, async () => {
  const shopper = await customer()
  // The last day ends everywhere on earth up to a day and a half later
  const order = await orderOf(shopper, { daysAgo: returns.windowDays + 2 })

  const late = await returnOf(shopper, order, [
    { lineItemId: lineOf(order, 'p-2').id, quantity: 1 },
  ])

  assert.equal(late.status, 400)
  assert.equal(late.body.code, 'RETURN_WINDOW_CLOSED')
})

test(
  "another customer's order answers 404 and keeps no return",
  CASES,
  async () => {
    const owner = await customer()
    const order = await orderOf(owner)

    const other = await returnOf(await customer(), order, [
      { lineItemId: lineOf(order, 'p-1').id, quantity: 1 },
    ])

    assert.equal(other.status, 404)
    const read = await owner.send('get', `/bff/order/${order.id}`)
    assert.deepEqual(read.body.returnItems, [])
  }
)

test('an invalid body answers 400 with its issues', CASES, async () => {
  const shopper = await customer()
  const order = await orderOf(shopper)

  const invalid = await shopper.send('post', `/bff/order/${order.id}/returns`, {
    items: [],
    reason: 'because',
  })

  assert.equal(invalid.status, 400)
  assert.ok(invalid.body.issues?.length)
})

test('the store config promises the same window and cost', CASES, async () => {
  const { body } = await browser(server).send('get', '/bff/store-config')

  assert.equal(body.returns.windowDays, returns.windowDays)
  assert.equal(
    body.returns.cost.regularPriceInCents,
    returns.cost[body.returns.cost.currency]
  )
})
