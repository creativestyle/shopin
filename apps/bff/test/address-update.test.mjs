// Updating an address on the built BFF and mock commerce and auth: the path names the address that changes; a body
// id other than the path id answers 400 and an address the customer does not have 404, both changing nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()

const address = (city) => ({
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  country: 'DE',
  streetName: 'Hauptstraße',
  postalCode: '10115',
  city,
})

/** A signed-in customer with addresses A (Berlin) and B (Munich), and their ids. */
async function customerWithTwoAddresses() {
  const shopper = browser(server)
  const email = `address-${randomBytes(4).toString('hex')}@example.com`
  const password = 'Secret123!'
  const registered = await shopper.send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password,
    acceptTerms: true,
  })
  assert.equal(registered.status, 200, JSON.stringify(registered.body))
  await shopper.send('post', '/bff/auth/confirm-email', {
    tokenValue: registered.body.emailToken,
  })
  const login = await shopper.send('post', '/bff/auth/login', {
    email,
    password,
  })
  assert.equal(login.status, 200, JSON.stringify(login.body))
  const a = await shopper.send(
    'post',
    '/bff/customer/me/addresses',
    address('Berlin')
  )
  const b = await shopper.send(
    'post',
    '/bff/customer/me/addresses',
    address('Munich')
  )
  assert.equal(a.status, 200, JSON.stringify(a.body))
  assert.equal(b.status, 200, JSON.stringify(b.body))
  return { shopper, a: a.body.id, b: b.body.id }
}

/** The customer's cities by address id. */
async function cities(shopper) {
  const { body } = await shopper.send('get', '/bff/customer/me/addresses')
  return Object.fromEntries(body.addresses.map(({ id, city }) => [id, city]))
}

test('the update changes the address named in the path', CASES, async () => {
  const { shopper, a, b } = await customerWithTwoAddresses()

  const response = await shopper.send(
    'put',
    `/bff/customer/me/addresses/${a}`,
    {
      ...address('Hamburg'),
      id: a,
    }
  )

  assert.equal(response.status, 200, JSON.stringify(response.body))
  assert.deepEqual(await cities(shopper), { [a]: 'Hamburg', [b]: 'Munich' })
})

test(
  "another address's id in the body answers 400 and changes nothing",
  CASES,
  async () => {
    const { shopper, a, b } = await customerWithTwoAddresses()

    const response = await shopper.send(
      'put',
      `/bff/customer/me/addresses/${a}`,
      { ...address('Hamburg'), id: b }
    )

    assert.equal(response.status, 400)
    assert.deepEqual(await cities(shopper), { [a]: 'Berlin', [b]: 'Munich' })
  }
)

test(
  'an address the customer does not have answers 404 and changes nothing',
  CASES,
  async () => {
    const { shopper, a, b } = await customerWithTwoAddresses()
    const { b: other } = await customerWithTwoAddresses()

    const response = await shopper.send(
      'put',
      `/bff/customer/me/addresses/${other}`,
      { ...address('Hamburg'), id: other }
    )

    assert.equal(response.status, 404)
    assert.deepEqual(await cities(shopper), { [a]: 'Berlin', [b]: 'Munich' })
  }
)
