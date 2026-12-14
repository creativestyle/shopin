// The order detail route on the built BFF and mock commerce, psp and auth: a customer reads their own order with its
// lines, discount and totals; for anyone else, and for an id no order has, the order does not exist.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()

/** A signed-in customer with their own cookies. */
async function customer() {
  const shopper = browser(server)
  const email = `order-${randomBytes(4).toString('hex')}@example.com`
  const password = 'Secret123!'
  const registered = await shopper.send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password,
    acceptTerms: true,
  })
  assert.equal(registered.status, 200, JSON.stringify(registered.body))
  const confirmed = await shopper.send('post', '/bff/auth/confirm-email', {
    tokenValue: registered.body.emailToken,
  })
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body))
  const login = await shopper.send('post', '/bff/auth/login', {
    email,
    password,
  })
  assert.equal(login.status, 200, JSON.stringify(login.body))
  return shopper
}

/** Two items at 10.00 with SAVE5 (5.00 off), paid on the mock psp: the order's id. */
async function placeDiscountedOrder(shopper) {
  await shopper.send('post', '/bff/cart/items', {
    productId: 'p-1',
    quantity: 2,
  })
  const applied = await shopper.send('post', '/bff/cart/discount-code', {
    code: 'SAVE5',
  })
  assert.equal(applied.status, 200, JSON.stringify(applied.body))
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  const initiated = await shopper.send('post', '/bff/payment/initiate')
  assert.equal(initiated.status, 201, JSON.stringify(initiated.body))
  const back = await shopper.send('post', '/bff/payment/return', {
    paymentId: initiated.body.paymentLink.split('/').pop(),
    params: { result: 'paid' },
  })
  assert.equal(back.body.status, 'paid', JSON.stringify(back.body))
  return back.body.orderId
}

test(
  'a customer reads their own order with its lines, discount and totals',
  CASES,
  async () => {
    const shopper = await customer()
    const orderId = await placeDiscountedOrder(shopper)

    const { status, body: order } = await shopper.send(
      'get',
      `/bff/order/${orderId}`
    )

    assert.equal(status, 200, JSON.stringify(order))
    assert.equal(order.id, orderId)
    assert.equal(order.lineItems.length, 1)
    assert.equal(order.lineItems[0].productId, 'p-1')
    assert.equal(order.lineItems[0].quantity, 2)
    assert.equal(order.lineItems[0].price.regularPriceInCents, 1000)
    assert.equal(order.subtotal.regularPriceInCents, 2000)
    assert.equal(order.discountAmount.regularPriceInCents, 500)
    assert.deepEqual(
      order.discountCodes.map(({ code, applied }) => ({ code, applied })),
      [{ code: 'SAVE5', applied: true }]
    )
    const shipping = order.shippingInfo?.price.regularPriceInCents ?? 0
    assert.equal(order.grandTotal.regularPriceInCents, 1500 + shipping)
  }
)

test("another customer's order answers 404", CASES, async () => {
  const orderId = await placeDiscountedOrder(await customer())
  const other = await customer()

  const response = await other.send('get', `/bff/order/${orderId}`)

  assert.equal(response.status, 404)
  assert.equal(response.body.lineItems, undefined)
})

test(
  "a guest's request for a customer's order answers 404",
  CASES,
  async () => {
    const orderId = await placeDiscountedOrder(await customer())

    const response = await browser(server).send('get', `/bff/order/${orderId}`)

    assert.equal(response.status, 404)
  }
)

test('an id no order has answers 404', CASES, async () => {
  const shopper = await customer()

  const response = await shopper.send('get', '/bff/order/mock-order-unknown')

  assert.equal(response.status, 404)
})
