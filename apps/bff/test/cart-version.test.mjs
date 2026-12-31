// The cart's version on the built BFF and mock commerce: each answer keeps it in a cookie for the next update
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()
const INVOICE = { paymentMethodId: 'invoice', provider: 'mocked' }

for (const [method, path, body] of [
  [
    'delete',
    '/bff/cart/items',
    (cart) => ({ lineItemId: cart.lineItems[0].id }),
  ],
  [
    'put',
    '/bff/payment/method',
    () => ({ ...INVOICE, paymentMethodName: 'I' }),
  ],
]) {
  test(`${method} ${path}: the cookie follows its answer`, CASES, async () => {
    const { jar, send } = browser(server)
    const item = { productId: 'p-1', quantity: 1 }
    const added = (await send('post', '/bff/cart/items', item)).body
    const updated = (await send(method, path, body(added))).body

    assert.ok(updated.version > added.version)
    const kept = `${updated.id.slice(-8)}.${updated.version}`
    assert.equal(jar.get('cart-version'), kept)
  })
}

// Each of these reads can set the cookie
for (const path of [
  '/bff/cart',
  '/bff/cart/shipping-methods',
  '/bff/payment/methods',
]) {
  test(`no cache keeps the answer of ${path}`, CASES, async () => {
    const { headers } = await browser(server).send('get', path)
    assert.equal(headers['cache-control'], 'private, no-store')
  })
}
