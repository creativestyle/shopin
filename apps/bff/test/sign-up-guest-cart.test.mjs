// Sign-up on the built BFF and mock commerce and auth: it signs nobody in, so the guest keeps the cart and wishlist
// (no signed-in cart or wishlist id is set), a refused sign-up changes nothing, and at sign-in both become the
// customer's.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()

const PASSWORD = 'Secret123!'
const account = () => ({
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: `sign-up-${randomBytes(4).toString('hex')}@example.com`,
  password: PASSWORD,
  acceptTerms: true,
})

/** A guest with one cart line and one wishlist item. */
async function guestWithCartAndWishlist() {
  const shopper = browser(server)
  await shopper.send('post', '/bff/cart/items', { productId: 'p-1' })
  await shopper.send('post', '/bff/wishlist/items', { productId: 'p-2' })
  return {
    ...shopper,
    cart: async () =>
      ((await shopper.send('get', '/bff/cart')).body?.lineItems ?? []).map(
        ({ productId, quantity }) => ({ productId, quantity })
      ),
    wishlist: async () =>
      ((await shopper.send('get', '/bff/wishlist')).body?.items ?? []).map(
        ({ product }) => product.id
      ),
    /** The cart and wishlist cookies the shopper holds, by name. */
    ids: () =>
      Object.fromEntries(
        [...shopper.jar].filter(
          ([name, value]) => /^(cart|wishlist)-/.test(name) && value
        )
      ),
  }
}

test(
  'after sign-up the guest keeps the same cart and wishlist, and no signed-in ids are set',
  CASES,
  async () => {
    const shopper = await guestWithCartAndWishlist()
    const ids = shopper.ids()

    const response = await shopper.send('post', '/bff/auth/register', account())

    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.deepEqual(shopper.ids(), ids)
    assert.deepEqual(await shopper.cart(), [{ productId: 'p-1', quantity: 1 }])
    assert.deepEqual(await shopper.wishlist(), ['p-2'])
  }
)

test(
  'a refused sign-up leaves the guest cart and wishlist as they were',
  CASES,
  async () => {
    const taken = account()
    await browser(server).send('post', '/bff/auth/register', taken)
    const shopper = await guestWithCartAndWishlist()
    const ids = shopper.ids()

    const response = await shopper.send('post', '/bff/auth/register', taken)

    assert.equal(response.status, 409)
    assert.deepEqual(shopper.ids(), ids)
    assert.deepEqual(await shopper.cart(), [{ productId: 'p-1', quantity: 1 }])
    assert.deepEqual(await shopper.wishlist(), ['p-2'])
  }
)

test(
  "after confirming and signing in, the guest's cart and wishlist are the customer's",
  CASES,
  async () => {
    const shopper = await guestWithCartAndWishlist()
    const details = account()
    const { body } = await shopper.send('post', '/bff/auth/register', details)
    await shopper.send('post', '/bff/auth/confirm-email', {
      tokenValue: body.emailToken,
    })

    const signedIn = await shopper.send('post', '/bff/auth/login', {
      email: details.email,
      password: PASSWORD,
    })

    assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body))
    assert.deepEqual(await shopper.cart(), [{ productId: 'p-1', quantity: 1 }])
    assert.deepEqual(await shopper.wishlist(), ['p-2'])
    // the cart is the account's: another browser signing in finds it
    const elsewhere = browser(server)
    await elsewhere.send('post', '/bff/auth/login', {
      email: details.email,
      password: PASSWORD,
    })
    const cart = (await elsewhere.send('get', '/bff/cart')).body
    assert.deepEqual(
      cart.lineItems.map(({ productId }) => productId),
      ['p-1']
    )
  }
)
