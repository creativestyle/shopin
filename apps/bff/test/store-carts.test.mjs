// Carts per store on the built BFF, mock commerce, auth and psp: each language has a store of its own, whose cart is
// found again after a switch and refused in the other store.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()

/** One browser, sending its requests in the language asked for. */
function shopper() {
  const jar = new Map()
  const inLanguage = (language) => {
    const { send } = browser(server, jar, { 'Accept-Language': language })
    return {
      send,
      add: (productId) => send('post', '/bff/cart/items', { productId }),
      cart: async () => {
        const { body } = await send('get', '/bff/cart')
        return (
          body?.id && {
            id: body.id,
            currency: body.currency,
            products: body.lineItems.map((line) => line.productId),
          }
        )
      },
    }
  }
  return { jar, us: inLanguage('en-US'), de: inLanguage('de-DE') }
}

test(
  "switching the language and back shows each store's own cart, in its currency",
  CASES,
  async () => {
    const { us, de } = shopper()
    await us.add('p-1')
    const usCart = await us.cart()

    assert.ok(!(await de.cart()), 'the other store starts without a cart')
    await de.add('p-2')
    const deCart = await de.cart()

    assert.deepEqual(
      [usCart.currency, usCart.products, deCart.currency, deCart.products],
      ['USD', ['p-1'], 'EUR', ['p-2']]
    )
    assert.deepEqual(await us.cart(), usCart)
    assert.deepEqual(await de.cart(), deCart)
  }
)

test(
  'a cart created in one store is refused in another: not shown, not changed, not paid, and its own cookie stays',
  CASES,
  async () => {
    const { jar, us, de } = shopper()
    await us.add('p-1')
    const usCart = await us.cart()
    const smuggle = () => jar.set('cart-guest-de-DE', usCart.id)

    smuggle()
    assert.ok(!(await de.cart()), 'not shown')
    assert.ok(!jar.get('cart-guest-de-DE'), 'the wrong cookie is dropped')
    smuggle()
    assert.equal((await de.send('post', '/bff/payment/initiate')).status, 404)
    smuggle()
    await de.add('p-2')

    const deCart = await de.cart()
    assert.notEqual(deCart.id, usCart.id, 'a cart of its own store instead')
    assert.deepEqual(deCart.products, ['p-2'])
    assert.equal(jar.get('cart-guest-en-US'), usCart.id)
    assert.deepEqual(await us.cart(), usCart)
  }
)

test(
  'a payment started in one store and settled from the other language makes one order of its cart',
  CASES,
  async () => {
    const { us, de } = shopper()
    await us.add('p-1')
    await us.send('put', '/bff/payment/method', {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })
    const { body } = await us.send('post', '/bff/payment/initiate')
    const paymentId = body.paymentLink.split('/').pop()
    const settle = ({ send }) =>
      send('post', '/bff/payment/return', {
        paymentId,
        params: { result: 'paid' },
      })

    const settled = (await settle(de)).body
    assert.equal(settled.status, 'paid')
    assert.deepEqual((await settle(us)).body, settled, 'the same order')
    assert.ok(!(await us.cart()), 'the cart was ordered')
  }
)
