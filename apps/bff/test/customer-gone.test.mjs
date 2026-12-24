// A customer the back office deleted or blocked, on the built BFF with the mock's commerce and sign-in: each signed-in
// browser of theirs is signed out at its next request, and the mock sign-in is asked to end their sign-in once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

process.env.MOCK_COMMERCE_TEST_HOOKS = 'true'
const { cases: CASES, server } = await nestApp(['commerce', 'psp', 'auth'], {
  errorFilter: true,
})

const PASSWORD = 'Secret123!'

let ended
/** The sessions the mock sign-in is asked to end the sign-in of, from the first call on: inside a case, so a setup
 * without the mock skips. */
function endSignInCalls() {
  if (!ended) {
    ended = []
    // the class the built BFF loaded: the same CommonJS file, so Node's module cache
    const shop = createRequire(import.meta.url).resolve('@config/shop')
    const { MockEndSignInService } = createRequire(shop)(
      '@integrations/mock-auth'
    )
    const { endSignIn } = MockEndSignInService.prototype
    MockEndSignInService.prototype.endSignIn = function (session) {
      ended.push(session)
      return endSignIn.call(this, session)
    }
  }
  return ended
}

const REMOVE = {
  deleted: (id) =>
    browser(server).send('delete', `/bff/mock-commerce/customers/${id}`),
  blocked: (id) =>
    browser(server).send('post', `/bff/mock-commerce/customers/${id}/block`),
}

/** A confirmed account; the function it answers signs it in on a browser. */
async function account() {
  const email = `gone-${randomBytes(4).toString('hex')}@example.com`
  const { body } = await browser(server).send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password: PASSWORD,
    acceptTerms: true,
  })
  await browser(server).send('post', '/bff/auth/confirm-email', {
    tokenValue: body.emailToken,
  })
  return (shopper) =>
    shopper.send('post', '/bff/auth/login', { email, password: PASSWORD })
}

/** The signed-in cart and wishlist cookies a browser holds. */
const signedInIds = (shopper) =>
  [...shopper.jar]
    .filter(
      ([name, value]) => /^(cart|wishlist)-logged/.test(name) && value !== ''
    )
    .map(([name]) => name)

/** A customer signed in on two browsers; the second holds their cart and wishlist. */
async function signedInTwice() {
  const signIn = await account()
  const first = browser(server)
  const second = browser(server)
  for (const shopper of [first, second]) {
    assert.equal((await signIn(shopper)).status, 200)
  }
  await second.send('post', '/bff/cart/items', { productId: 'p-1' })
  await second.send('post', '/bff/wishlist/items', { productId: 'p-2' })
  assert.equal(signedInIds(second).length, 2)
  const { id } = (await first.send('get', '/bff/customer/me')).body
  assert.ok(id)
  return { first, second, id, signIn }
}

/** The signed-out answer: a 401 with the code, the session cookie cleared. */
function assertSignedOut(response) {
  assert.equal(response.status, 401, JSON.stringify(response.body))
  assert.equal(response.body.code, 'SIGNED_OUT')
  assert.ok(
    (response.headers['set-cookie'] ?? []).some((c) =>
      c.startsWith('session=;')
    ),
    'the session cookie is cleared'
  )
}

/** A guest's answer: no error, nobody signed in. */
async function assertGuest(shopper) {
  const me = await shopper.send('get', '/bff/customer/me')
  assert.equal(me.status, 200)
  assert.equal(me.body.email, undefined)
}

for (const how of ['deleted', 'blocked']) {
  test(
    `a ${how} customer is signed out on both browsers at their next request, the sign-in ended once`,
    CASES,
    async () => {
      const { first, second, id } = await signedInTwice()
      const ended = endSignInCalls()
      const before = ended.length

      assert.equal((await REMOVE[how](id)).status, 204)

      for (const shopper of [first, second]) {
        assertSignedOut(await shopper.send('get', '/bff/customer/me'))
        assert.deepEqual(signedInIds(shopper), [])
      }
      // the mock ended the second browser's session with the first's: once per identity is pinned in auth-swap.test.mjs
      assert.equal(ended.length - before, 1)
      for (const shopper of [first, second]) {
        await assertGuest(shopper)
      }
      // the next account to sign in there starts without the gone customer's cart
      assert.equal((await (await account())(second)).status, 200)
      const cart = await second.send('get', '/bff/cart')
      assert.deepEqual(cart.body?.lineItems ?? [], [])
    }
  )
}

test(
  'a blocked customer who signs in again is signed out at the first read of the customer, and stays signed out',
  CASES,
  async () => {
    const { id, signIn } = await signedInTwice()
    await REMOVE.blocked(id)
    const again = browser(server)

    // refusing the sign-in is not built: it succeeds, and the first read ends it
    assert.equal((await signIn(again)).status, 200)
    const ended = endSignInCalls()
    const before = ended.length
    assertSignedOut(await again.send('get', '/bff/customer/me'))

    assert.equal(ended.length - before, 1)
    await assertGuest(again)
  }
)
