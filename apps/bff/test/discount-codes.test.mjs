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

/** Each line's full total and, when reduced, what it is charged. */
const lineTotals = ({ lineItems }) =>
  lineItems.map(({ total }) => [
    total.regularPriceInCents,
    total.discountedPriceInCents,
  ])

test(
  'a matching discount is on each line and named with its amount, and goes once the line that triggers it is removed',
  CASES,
  async () => {
    const shopper = await shopperWithItems(9)
    const second = { productId: 'p-2', quantity: 2 }
    await shopper.send('post', '/bff/cart/items', second)

    const { body: cart } = await shopper.send(
      'post',
      '/bff/cart/discount-code',
      { code: 'OVER100' }
    )

    // 10.00 over lines of 90.00 and 20.00, which add up to the total
    assert.deepEqual(lineTotals(cart), [
      [9000, 8182],
      [2000, 1818],
    ])
    assert.equal(cart.subtotal.regularPriceInCents, 11000)
    assert.equal(cart.grandTotal.regularPriceInCents, 8182 + 1818)
    const [{ name, target, amount }, ...others] = cart.discounts
    assert.deepEqual(
      [name, target, amount.regularPriceInCents, others],
      ['Large basket bonus', 'items', 1000, []]
    )

    const { body: left } = await shopper.send('delete', '/bff/cart/items', {
      lineItemId: cart.lineItems[1].id,
    })

    assert.deepEqual(lineTotals(left), [[9000, undefined]])
    assert.equal(left.discounts, undefined)
    assert.equal(left.discountAmount, undefined)
    assert.equal(left.grandTotal.regularPriceInCents, 9000)
  }
)
