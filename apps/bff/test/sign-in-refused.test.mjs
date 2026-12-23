// A refused sign-in on the built BFF and mock commerce and auth, answered as main.ts answers clients: a wrong e-mail
// or password is 401 with or without a guest cart and leaves that cart as it was; an account whose e-mail is not
// verified hears so (403) only after the right password.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp(undefined, {
  errorFilter: true,
})

const PASSWORD = 'Secret123!'
const WRONG_PASSWORD = 'Wrong123!'
const newEmail = () => `sign-in-${randomBytes(4).toString('hex')}@example.com`

/** A registered account's e-mail; `verified: false` leaves the e-mail unconfirmed. */
async function account({ verified = true } = {}) {
  const email = newEmail()
  const visitor = browser(server)
  const { body } = await visitor.send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password: PASSWORD,
    acceptTerms: true,
  })
  if (verified) {
    await visitor.send('post', '/bff/auth/confirm-email', {
      tokenValue: body.emailToken,
    })
  }
  return email
}

/** A guest, with one cart line if `withCart`. `cart()` reads the cart the guest holds: its cookies, id and lines. */
async function guest({ withCart }) {
  const shopper = browser(server)
  if (withCart) {
    await shopper.send('post', '/bff/cart/items', { productId: 'p-1' })
  }
  const cart = async () => {
    const { body } = await shopper.send('get', '/bff/cart')
    return {
      cookies: Object.fromEntries(
        [...shopper.jar].filter(([name, value]) => /^cart-/.test(name) && value)
      ),
      id: body?.id,
      lines: (body?.lineItems ?? []).map(({ productId, quantity }) => ({
        productId,
        quantity,
      })),
    }
  }
  return { ...shopper, cart }
}

const signIn = (shopper, email, password) =>
  shopper.send('post', '/bff/auth/login', { email, password })

for (const withCart of [false, true]) {
  test(
    `a wrong password ${withCart ? 'with' : 'without'} a guest cart answers 401 and leaves the cart as it was`,
    CASES,
    async () => {
      const email = await account()
      const shopper = await guest({ withCart })
      const before = await shopper.cart()

      const response = await signIn(shopper, email, WRONG_PASSWORD)

      assert.equal(response.status, 401, JSON.stringify(response.body))
      assert.deepEqual(await shopper.cart(), before)
    }
  )
}

test(
  'an unknown e-mail with a guest cart answers 401 and leaves the cart as it was',
  CASES,
  async () => {
    const shopper = await guest({ withCart: true })
    const before = await shopper.cart()

    const response = await signIn(shopper, newEmail(), WRONG_PASSWORD)

    assert.equal(response.status, 401, JSON.stringify(response.body))
    assert.deepEqual(await shopper.cart(), before)
  }
)

test(
  'a wrong password for an account whose e-mail is not verified answers 401, the right one 403, and the cart stays as it was',
  CASES,
  async () => {
    const email = await account({ verified: false })
    const shopper = await guest({ withCart: true })
    const before = await shopper.cart()

    const wrong = await signIn(shopper, email, WRONG_PASSWORD)
    const right = await signIn(shopper, email, PASSWORD)

    assert.equal(wrong.status, 401, JSON.stringify(wrong.body))
    assert.equal(right.status, 403, JSON.stringify(right.body))
    assert.deepEqual(await shopper.cart(), before)
  }
)
