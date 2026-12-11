// Discount codes on the built BFF and mock commerce: each refused code says its own reason, and payment does not
// start on a code that stopped applying; the cart stays as it was, code included.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()

/** A shopper with `quantity` items at 10.00 each. */
async function shopperWithItems(quantity) {
  const shopper = browser(server)
  await shopper.send('post', '/bff/cart/items', { productId: 'p-1', quantity })
  return shopper
}

for (const [code, reason] of [
  ['NOPE', 'invalid'],
  ['INACTIVE', 'inactive'],
  ['EXPIRED', 'outOfPeriod'],
  ['NOTYET', 'outOfPeriod'],
  ['USEDUP', 'usedUp'],
  ['OVER100', 'notApplicable'],
]) {
  test(`${code} is refused with ${reason}`, CASES, async () => {
    const shopper = await shopperWithItems(2)

    const response = await shopper.send('post', '/bff/cart/discount-code', {
      code,
    })

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, reason)
  })
}

test(
  'payment does not start on a code that stopped applying, and the cart stays as it was',
  CASES,
  async () => {
    const shopper = await shopperWithItems(10)
    const applied = await shopper.send('post', '/bff/cart/discount-code', {
      code: 'OVER100',
    })
    assert.equal(applied.status, 200, JSON.stringify(applied.body))
    await shopper.send('put', '/bff/cart/items', {
      lineItemId: applied.body.lineItems[0].id,
      quantity: 9,
    })
    await shopper.send('put', '/bff/payment/method', {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })
    const before = (await shopper.send('get', '/bff/cart')).body

    const response = await shopper.send('post', '/bff/payment/initiate')

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'notApplicable')
    const cart = (await shopper.send('get', '/bff/cart')).body
    assert.deepEqual(cart.discountCodes, [
      {
        id: 'mock-discount-OVER100',
        code: 'OVER100',
        applied: false,
        reason: 'notApplicable',
      },
    ])
    assert.deepEqual(cart.lineItems, before.lineItems)
    assert.deepEqual(cart.grandTotal, before.grandTotal)
    assert.equal(shopper.jar.has('payment-id'), false)
  }
)
