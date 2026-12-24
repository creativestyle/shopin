// Social sign-in on the built BFF with mock commerce and auth, through the mock's test provider: started by the
// storefront, answered on the provider's consent page, completed from the storefront's return page. An existing
// customer is linked only by an e-mail address the provider verified; the guest's cart becomes the customer's.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

process.env.MOCK_AUTH_TEST_PROVIDER = 'true'
const { cases: CASES, server } = await nestApp()

const PROVIDER = 'test-provider'
const PASSWORD = 'Secret123!'
const uniqueEmail = () => `social-${randomBytes(4).toString('hex')}@example.com`

/** A customer registered and confirmed through the BFF, with one line in their cart. */
async function customerWithCartLine(email, productId) {
  const shopper = browser(server)
  const { body } = await shopper.send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password: PASSWORD,
    acceptTerms: true,
  })
  await shopper.send('post', '/bff/auth/confirm-email', {
    tokenValue: body.emailToken,
  })
  await shopper.send('post', '/bff/auth/login', { email, password: PASSWORD })
  await shopper.send('post', '/bff/cart/items', { productId })
  return (await shopper.send('get', '/bff/customer/me')).body.id
}

/** A guest with one cart line, who signs in with the test provider. */
async function guestWithCartLine(productId = 'p-guest') {
  const shopper = browser(server)
  await shopper.send('post', '/bff/cart/items', { productId })
  return {
    ...shopper,
    /** Starts the sign-in, consents as `email` on the provider's page, and answers the query it sends back with. */
    async consent(email, verified) {
      const started = await shopper.send(
        'post',
        `/bff/auth/social/${PROVIDER}/start`,
        {}
      )
      assert.equal(started.status, 200, JSON.stringify(started.body))
      const page = new URL(started.body.url, 'http://bff.test/bff/')
      const state = page.searchParams.get('state')
      const query = new URLSearchParams({ state, email, firstName: 'Social' })
      if (verified) {
        query.set('verified', 'true')
      }
      const answer = await request(server()).get(
        `/bff/mock-auth/social/authorize?${query}`
      )
      assert.equal(answer.status, 302)
      const back = new URL(answer.headers.location)
      assert.equal(
        `${back.origin}${back.pathname}`,
        `http://localhost:3000/sign-in/social/${PROVIDER}`
      )
      return Object.fromEntries(back.searchParams)
    },
    complete: (params) =>
      shopper.send('post', `/bff/auth/social/${PROVIDER}/complete`, {
        params,
      }),
    async signIn(email, verified) {
      return this.complete(await this.consent(email, verified))
    },
    me: async () => (await shopper.send('get', '/bff/customer/me')).body,
    cart: async () =>
      ((await shopper.send('get', '/bff/cart')).body?.lineItems ?? []).map(
        ({ productId }) => productId
      ),
  }
}

test('the store config offers the test provider', CASES, async () => {
  const { body } = await browser(server).send('get', '/bff/store-config')
  assert.deepEqual(
    body.socialProviders.map(({ id, name }) => ({ id, name })),
    [{ id: PROVIDER, name: 'Test Provider' }]
  )
})

test(
  "a verified e-mail address signs in to the customer who has it, the guest's line beside theirs",
  CASES,
  async () => {
    const email = uniqueEmail()
    const customerId = await customerWithCartLine(email, 'p-customer')
    const shopper = await guestWithCartLine()

    const response = await shopper.signIn(email, true)

    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.deepEqual(response.body, { success: true })
    assert.equal((await shopper.me()).id, customerId)
    assert.deepEqual((await shopper.cart()).sort(), ['p-customer', 'p-guest'])
  }
)

test(
  "an unverified e-mail address no customer has gets a new customer, the guest's cart theirs",
  CASES,
  async () => {
    const email = uniqueEmail()
    const shopper = await guestWithCartLine()

    const response = await shopper.signIn(email, false)

    assert.equal(response.status, 200, JSON.stringify(response.body))
    const me = await shopper.me()
    assert.match(me.id, /^mock-customer-/)
    // the unverified address is not the customer's; neither is the stand-in it got, which never leaves the BFF
    assert.equal(me.email, '')
    assert.equal(me.firstName, 'Social')
    assert.deepEqual(await shopper.cart(), ['p-guest'])

    // the next sign-in, now verified, finds the same customer by the provider's subject
    const again = await guestWithCartLine('p-later')
    await again.signIn(email, true)
    assert.equal((await again.me()).id, me.id)
  }
)

test(
  'an unverified e-mail address a customer has is refused with 409: no sign-in, the guest keeps the cart',
  CASES,
  async () => {
    const email = uniqueEmail()
    const customerId = await customerWithCartLine(email, 'p-customer')
    const shopper = await guestWithCartLine()

    const response = await shopper.signIn(email.toUpperCase(), false)

    assert.equal(response.status, 409)
    assert.equal((await shopper.me()).email, undefined)
    assert.deepEqual(await shopper.cart(), ['p-guest'])
    // the customer's account is untouched: no line of the guest's in it
    const owner = browser(server)
    await owner.send('post', '/bff/auth/login', { email, password: PASSWORD })
    assert.equal(
      (await owner.send('get', '/bff/customer/me')).body.id,
      customerId
    )
    assert.deepEqual(
      (await owner.send('get', '/bff/cart')).body.lineItems.map(
        ({ productId }) => productId
      ),
      ['p-customer']
    )
  }
)

test(
  'an answer is completed once, in the browser that started it, with its own state',
  CASES,
  async () => {
    const shopper = await guestWithCartLine()
    const params = await shopper.consent(uniqueEmail(), true)

    const forged = await shopper.complete({ ...params, state: 'forged' })
    assert.equal(forged.status, 400)
    assert.equal((await shopper.me()).email, undefined)
    // another answer leaves the start waiting: the genuine one completes it, once
    assert.equal((await shopper.complete(params)).status, 200)
    assert.equal((await shopper.complete(params)).status, 400)

    const other = await guestWithCartLine()
    const elsewhere = await shopper.consent(uniqueEmail(), true)
    assert.equal((await other.complete(elsewhere)).status, 400)
  }
)

/** The shopper's answers of the BFF so far, as one text: none may hold a stand-in address. */
const STAND_IN = /unverified\.invalid/i

test(
  'an unverified sign-in never takes the address: its owner signs up with it later, and each keeps an account and a cart of their own',
  CASES,
  async () => {
    const email = uniqueEmail()
    const first = await guestWithCartLine('p-first')
    assert.equal((await first.signIn(email, false)).status, 200)
    const firstId = (await first.me()).id

    const owner = browser(server)
    const registered = await owner.send('post', '/bff/auth/register', {
      firstName: 'Owner',
      lastName: 'Real',
      email,
      password: PASSWORD,
      acceptTerms: true,
    })
    assert.equal(registered.status, 200, JSON.stringify(registered.body))
    await owner.send('post', '/bff/auth/confirm-email', {
      tokenValue: registered.body.emailToken,
    })
    assert.equal(
      (
        await owner.send('post', '/bff/auth/login', {
          email,
          password: PASSWORD,
        })
      ).status,
      200
    )
    await owner.send('post', '/bff/cart/items', { productId: 'p-owner' })
    const ownerMe = (await owner.send('get', '/bff/customer/me')).body
    assert.notEqual(ownerMe.id, firstId)
    assert.equal(ownerMe.email, email)

    // the first person's next sign-in, still unverified, opens their own account, not the owner's
    const again = await guestWithCartLine('p-again')
    assert.equal((await again.signIn(email, false)).status, 200)
    assert.equal((await again.me()).id, firstId)
    assert.deepEqual((await again.cart()).sort(), ['p-again', 'p-first'])
    assert.deepEqual(
      (await owner.send('get', '/bff/cart')).body.lineItems.map(
        ({ productId }) => productId
      ),
      ['p-owner']
    )
    // the same person at the provider, the address verified there since, keeps their own account
    const verified = await guestWithCartLine('p-verified')
    assert.equal((await verified.signIn(email, true)).status, 200)
    assert.equal((await verified.me()).id, firstId)
  }
)

test(
  'two first unverified sign-ins of one person at once get one customer',
  CASES,
  async () => {
    const email = uniqueEmail()
    const a = await guestWithCartLine('p-a')
    const b = await guestWithCartLine('p-b')
    const [answerA, answerB] = [
      await a.consent(email, false),
      await b.consent(email, false),
    ]

    const statuses = (
      await Promise.all([a.complete(answerA), b.complete(answerB)])
    ).map(({ status }) => status)

    assert.deepEqual(statuses, [200, 200])
    assert.equal((await a.me()).id, (await b.me()).id)
  }
)

test(
  'the stand-in address is in no answer: the sign-in, the customer read and updated, an order and its list',
  CASES,
  async () => {
    const shopper = await guestWithCartLine('p-order')
    const answers = []
    const keep = (response) => {
      answers.push(JSON.stringify(response.body))
      return response
    }
    keep(await shopper.signIn(uniqueEmail(), false))
    keep(await shopper.send('get', '/bff/customer/me'))
    keep(
      await shopper.send('put', '/bff/customer/me', {
        firstName: 'Renamed',
        lastName: 'Shopper',
      })
    )
    keep(await shopper.send('get', '/bff/cart'))
    keep(
      await shopper.send('put', '/bff/cart/billing-address', {
        firstName: 'Renamed',
        lastName: 'Shopper',
        email: 'typed@example.com',
        streetName: 'Main Street',
        postalCode: '10115',
        city: 'Berlin',
        country: 'DE',
      })
    )
    await shopper.send('put', '/bff/payment/method', {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })
    const started = keep(await shopper.send('post', '/bff/payment/initiate'))
    assert.equal(started.status, 201, JSON.stringify(started.body))
    const back = keep(
      await shopper.send('post', '/bff/payment/return', {
        paymentId: started.body.paymentLink.split('/').pop(),
        params: { result: 'paid' },
      })
    )
    assert.equal(back.body.status, 'paid')
    const order = keep(
      await shopper.send('get', `/bff/order/${back.body.orderId}`)
    )
    assert.equal(order.body.email, 'typed@example.com')
    keep(await shopper.send('get', '/bff/order'))

    for (const answer of answers) {
      assert.doesNotMatch(answer, STAND_IN)
    }
  }
)
