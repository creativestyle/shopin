// Stock before and after payment on the built BFF, mock commerce and mock psp: payment does not start while a line asks
// for more than its stock, naming the line, and an order the mock refuses for stock after payment is not created and
// its payment is refunded once.
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'
import { readyToPay } from './support/browser.mjs'
import { refundsOf } from './support/mock-psp.mjs'

process.env.MOCK_COMMERCE_TEST_HOOKS = 'true'
const { cases: CASES, server } = await nestApp()

// The mock commerce's fixture (STOCK_PRODUCTS): 2 of its default variant
const PARTLY_SOLD_OUT = 'e2e-partly-sold-out'

/** Sets the fixture variant's stock through the mock's back-office hook; null restores the fixture's. */
async function setStock(variantId, availableQuantity) {
  const response = await request(server())
    .post(`/bff/mock-commerce/stock/${PARTLY_SOLD_OUT}`)
    .send({ variantId, availableQuantity })
  assert.equal(response.status, 204, JSON.stringify(response.body))
}

let changed
afterEach(async () => {
  if (changed) {
    await setStock(changed, null)
    changed = undefined
  }
})

/** A shopper with 2 of the fixture's default variant and one item that tracks no stock, a payment method chosen. */
async function shopperWithTwo() {
  const shopper = browser(server)
  const { id: productId, variantId } = (
    await shopper.send('get', `/bff/product/slug/${PARTLY_SOLD_OUT}/page`)
  ).body.product
  const added = await shopper.send('post', '/bff/cart/items', {
    productId,
    variantId,
    quantity: 2,
  })
  assert.equal(added.status, 201, JSON.stringify(added.body))
  await shopper.send('post', '/bff/cart/items', { productId: 'p-1' })
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  await readyToPay(shopper.send)
  const line = added.body.lineItems.find((l) => l.productId === productId)
  return { shopper, variantId, line: line.id }
}

test(
  'payment does not start while a line asks for more than its stock, naming the line; nothing is started',
  CASES,
  async () => {
    const { shopper, variantId, line } = await shopperWithTwo()
    changed = variantId
    await setStock(variantId, 1)

    const response = await shopper.send('post', '/bff/payment/initiate')

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'quantityAboveStock')
    assert.deepEqual(response.body.details, { lineItemIds: [line] })
    assert.equal(shopper.jar.has('payment-id'), false)
    // The cart shows the line's stock, so the shopper sees which line is short
    const cart = (await shopper.send('get', '/bff/cart')).body
    const short = cart.lineItems.find((l) => l.id === line)
    assert.deepEqual(
      { quantity: short.quantity, maxQuantity: short.maxQuantity },
      { quantity: 2, maxQuantity: 1 }
    )
    assert.ok(
      cart.lineItems
        .filter((l) => l.id !== line)
        .every((l) => l.maxQuantity === undefined)
    )

    // Lowered to the stock: payment starts, no earlier payment holds it back
    await shopper.send('put', '/bff/cart/items', {
      lineItemId: line,
      quantity: 1,
    })
    const started = await shopper.send('post', '/bff/payment/initiate')
    assert.equal(started.status, 201, JSON.stringify(started.body))
  }
)

test('payment starts for lines within their stock', CASES, async () => {
  const { shopper } = await shopperWithTwo()

  const started = await shopper.send('post', '/bff/payment/initiate')

  assert.equal(started.status, 201, JSON.stringify(started.body))
})

test(
  'an order the mock refuses for stock after payment is not created, and its payment is refunded once',
  CASES,
  async () => {
    const { shopper, variantId } = await shopperWithTwo()
    const cart = (await shopper.send('get', '/bff/cart')).body
    const started = await shopper.send('post', '/bff/payment/initiate')
    assert.equal(started.status, 201, JSON.stringify(started.body))
    const paymentId = started.body.paymentLink.split('/').pop()
    changed = variantId
    // Another shopper bought one meanwhile
    await setStock(variantId, 1)
    const returnFrom = (params) =>
      shopper.send('post', '/bff/payment/return', { paymentId, params })

    const back = await returnFrom({ result: 'paid' })

    assert.equal(back.body.status, 'unordered')
    assert.equal(back.body.orderId, undefined)
    const short = cart.lineItems.find(({ quantity }) => quantity === 2)
    const refusal = {
      reason: 'outOfStock',
      details: { lines: [{ lineItemId: short.id, availableQuantity: 1 }] },
    }
    assert.deepEqual(back.body.refusal, refusal)
    // The provider's notification and a reload settle it once more, at once
    const [notified, reloaded] = await Promise.all([
      request(server()).post('/bff/payment/notify').send({ paymentId }),
      returnFrom(undefined),
    ])
    assert.equal(notified.status, 204)
    assert.equal(reloaded.body.status, 'unordered')
    // Refused for its mark this time, so the reason comes from the cart
    assert.deepEqual(reloaded.body.refusal, refusal)
    assert.equal((await shopper.send('get', '/bff/cart')).body.id, cart.id)
    assert.deepEqual(refundsOf(paymentId), [
      { paymentId, cartId: cart.id, amount: cart.grandTotal, kind: 'refunded' },
    ])
  }
)
