// Customer groups on the built BFF, mock commerce and auth: the session route names a signed-in customer's groups and a
// guest's none, a code limited to a group applies to its members only, and no shopper picks their own group.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

process.env.MOCK_COMMERCE_TEST_HOOKS = 'true'
const { cases: CASES, server } = await nestApp()

// The mock commerce's fixture: MEMBERS10 is limited to this group
const MEMBERS = 'mock-members'
const PASSWORD = 'Secret123!'

const me = async (shopper) =>
  (await shopper.send('get', '/bff/customer/me')).body

/** A signed-in customer; `fields` go into the sign-up request too. */
async function signedInCustomer(fields = {}) {
  const shopper = browser(server)
  const email = `groups-${randomBytes(4).toString('hex')}@example.com`
  const { body } = await shopper.send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password: PASSWORD,
    acceptTerms: true,
    ...fields,
  })
  await shopper.send('post', '/bff/auth/confirm-email', {
    tokenValue: body.emailToken,
  })
  const signedIn = await shopper.send('post', '/bff/auth/login', {
    email,
    password: PASSWORD,
  })
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body))
  return shopper
}

/** A signed-in customer the back office put into the members' group. */
async function signedInMember() {
  const shopper = await signedInCustomer()
  const response = await request(server())
    .post(`/bff/mock-commerce/customers/${(await me(shopper)).id}/groups`)
    .send({ customerGroupIds: [MEMBERS] })
  assert.equal(response.status, 204, JSON.stringify(response.body))
  return shopper
}

/** The answer to MEMBERS10 on the shopper's cart with 2 items at 10.00 each. */
async function membersCode(shopper) {
  await shopper.send('post', '/bff/cart/items', {
    productId: 'p-1',
    quantity: 2,
  })
  return shopper.send('post', '/bff/cart/discount-code', { code: 'MEMBERS10' })
}

test(
  "the session route names a member's groups, and nothing after sign-out",
  CASES,
  async () => {
    const shopper = await signedInMember()
    assert.deepEqual((await me(shopper)).customerGroupIds, [MEMBERS])

    const signedOut = await shopper.send('post', '/bff/auth/logout')

    assert.ok(signedOut.ok, JSON.stringify(signedOut.body))
    const response = await shopper.send('get', '/bff/customer/me')
    assert.equal(response.status, 200)
    assert.doesNotMatch(response.text, /customerGroupIds/)
  }
)

test('the session route has no groups for a guest', CASES, async () => {
  const guest = browser(server)
  await guest.send('post', '/bff/cart/items', { productId: 'p-1' })

  const response = await guest.send('get', '/bff/customer/me')

  assert.equal(response.status, 200)
  assert.doesNotMatch(response.text, /customerGroupIds/)
})

test("the group's code applies to a member's cart", CASES, async () => {
  const response = await membersCode(await signedInMember())

  assert.equal(response.status, 200, JSON.stringify(response.body))
  assert.equal(response.body.grandTotal.regularPriceInCents, 1000)
})

test(
  "the group's code is refused on a guest's cart, which stays as it was",
  CASES,
  async () => {
    const guest = browser(server)

    const response = await membersCode(guest)

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'notApplicable')
    const cart = (await guest.send('get', '/bff/cart')).body
    assert.equal(cart.discountCodes, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000)
  }
)

test(
  'a shopper cannot pick a group at sign-up or in their account',
  CASES,
  async () => {
    const shopper = await signedInCustomer({ customerGroupIds: [MEMBERS] })
    assert.deepEqual((await me(shopper)).customerGroupIds, [])

    const updated = await shopper.send('put', '/bff/customer/me', {
      firstName: 'Grace',
      lastName: 'Hopper',
      customerGroupIds: [MEMBERS],
    })

    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    const customer = await me(shopper)
    assert.equal(customer.firstName, 'Grace')
    assert.deepEqual(customer.customerGroupIds, [])
  }
)
