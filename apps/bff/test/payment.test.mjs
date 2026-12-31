// Payment by redirect and return on the built BFF, mock commerce and mock psp: payment starts only for the caller's
// own cart, and an order exists only once the payment integration says the cart is paid, whether the shopper's
// return or the provider's notification asks first; a paid payment the cart's order refuses is refunded once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'
import { browser as sharedBrowser } from './support/browser.mjs'
import { readyToPay } from './support/browser.mjs'
import { refundsOf } from './support/mock-psp.mjs'

process.env.MOCK_COMMERCE_TEST_HOOKS = 'true'
const { cases: CASES, server } = await nestApp(['commerce', 'psp', 'auth'], {
  errorFilter: true,
})
// The mock psp's pending payment turns paid after 3 s (PENDING_CONFIRMATION_MS)
const CONFIRMED = 3500

/** A browser with its own cookies; `headers` go with every request. */
function browser(headers) {
  const { jar, send } = sharedBrowser(server, undefined, headers)
  return {
    jar,
    send,
    lineItems: async () =>
      (await send('get', '/bff/cart')).body?.lineItems?.length ?? 0,
    cartId: async () => (await send('get', '/bff/cart')).body?.id,
    addItem: (productId = 'p-1') =>
      send('post', '/bff/cart/items', { productId }),
    /** Back from the pretend page; `result` is the shopper's choice there, if any. */
    returnFrom: async (paymentId, result) =>
      (
        await send('post', '/bff/payment/return', {
          paymentId,
          params: result ? { result } : undefined,
        })
      ).body,
    orders: async () => (await send('get', '/bff/order')).body.total,
    signUpAndIn: async () => {
      const email = `payment-${randomBytes(4).toString('hex')}@example.com`
      const password = 'Secret123!'
      const { body } = await send('post', '/bff/auth/register', {
        firstName: 'Ada',
        lastName: 'Lovelace',
        email,
        password,
        acceptTerms: true,
      })
      await send('post', '/bff/auth/confirm-email', {
        tokenValue: body.emailToken,
      })
      await send('post', '/bff/auth/login', { email, password })
    },
  }
}

/** The ids of the methods the payment step lists for the shopper's cart. */
async function offered(shopper) {
  const response = await shopper.send('get', '/bff/payment/methods')
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body.paymentMethods.map(({ id }) => id)
}

const billTo = (shopper, country) =>
  shopper.send('put', '/bff/cart/billing-address', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    streetName: 'Main Street',
    postalCode: '10115',
    city: 'Berlin',
    country,
  })

/** A cart with one item and a payment method, payment started: the payment id from the link. */
async function startPayment(shopper, body) {
  await shopper.addItem()
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  await readyToPay(shopper.send)
  const response = await shopper.send('post', '/bff/payment/initiate', body)
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body.paymentLink.split('/').pop()
}

const notify = (body) =>
  request(server()).post('/bff/payment/notify').send(body)

/** Each turns the cart of a started payment into one the commerce integration will not order once it is paid. */
const REFUSALS = {
  'the cart changed after payment started, so the amount paid differs': (
    shopper
  ) => shopper.addItem('p-2'),
}

test(
  "payment starts for the caller's own cart, whatever cart id the request names",
  CASES,
  async () => {
    const victim = browser()
    await victim.addItem()
    await victim.addItem('p-2')
    const victimCartId = await victim.cartId()
    const shopper = browser()

    const paymentId = await startPayment(shopper, { cartId: victimCartId })

    const back = await shopper.returnFrom(paymentId, 'paid')
    assert.equal(back.status, 'paid')
    assert.match(back.orderId, /^mock-order-/)
    assert.equal(await shopper.lineItems(), 0, "the caller's cart was ordered")
    assert.equal(await victim.lineItems(), 2, 'the other cart is untouched')
  }
)

for (const result of ['failed', 'cancelled']) {
  test(`a ${result} payment creates nothing`, CASES, async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)

    assert.deepEqual(await shopper.returnFrom(paymentId, result), {
      status: 'failed',
    })
    assert.equal(await shopper.lineItems(), 1)
  })
}

test('a pending payment creates nothing', CASES, async () => {
  const shopper = browser()
  const paymentId = await startPayment(shopper)

  assert.deepEqual(await shopper.returnFrom(paymentId, 'pending'), {
    status: 'pending',
  })
  assert.equal((await notify({ paymentId })).status, 204)
  assert.equal(await shopper.lineItems(), 1)
})

test('a paid payment creates its order once', CASES, async () => {
  const shopper = browser()
  await shopper.signUpAndIn()
  const paymentId = await startPayment(shopper)

  const first = await shopper.returnFrom(paymentId, 'paid')
  assert.equal(first.status, 'paid')
  assert.equal((await notify({ paymentId })).status, 204)
  // A reload, or a provider that sends no payment id back: the browser's own payment
  assert.deepEqual(await shopper.returnFrom(undefined, 'failed'), first)

  assert.equal(await shopper.orders(), 1)
  assert.deepEqual(refundsOf(paymentId), [])
})

test(
  'two returns and the notification of a paid payment at once make one order, and nothing is given back',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const paymentId = await startPayment(shopper)

    // A reload while the first return is still being answered
    const [first, reloaded, notified] = await Promise.all([
      shopper.returnFrom(paymentId, 'paid'),
      shopper.returnFrom(paymentId, 'paid'),
      notify({ paymentId }),
    ])

    assert.equal(first.status, 'paid')
    assert.deepEqual(reloaded, first)
    assert.equal(notified.status, 204)
    assert.equal(await shopper.orders(), 1)
    assert.deepEqual(refundsOf(paymentId), [])
  }
)

test(
  'a return reloaded while the payment is pending stays pending, then shows its one order',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const paymentId = await startPayment(shopper)

    for (let load = 0; load < 2; load++) {
      const back = await shopper.returnFrom(paymentId, 'pending')
      assert.equal(back.status, 'pending')
    }
    await sleep(CONFIRMED)

    const back = await shopper.returnFrom(paymentId, 'pending')
    assert.equal(back.status, 'paid')
    assert.deepEqual(await shopper.returnFrom(paymentId, 'pending'), back)
    assert.equal(await shopper.orders(), 1)
  }
)

test(
  "the provider's confirmation creates the order once with no session; the shopper's return shows it",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const paymentId = await startPayment(shopper)
    assert.equal(
      (await shopper.returnFrom(paymentId, 'pending')).status,
      'pending'
    )

    // The shopper has left: the confirmation comes with no session
    await sleep(CONFIRMED)
    assert.equal(await shopper.orders(), 1, 'ordered in-process')
    assert.equal((await notify({ paymentId })).status, 204)

    const back = await shopper.returnFrom(paymentId)
    assert.equal(back.status, 'paid')
    assert.match(back.orderId, /^mock-order-/)
    assert.equal(await shopper.lineItems(), 0)
    assert.equal(await shopper.orders(), 1)
  }
)

test(
  'a remembered cart ordered behind the shopper is dropped, and the next item starts a new one',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const paymentId = await startPayment(shopper)
    const orderedId = await shopper.cartId()
    const remembered = (id) => [...shopper.jar.values()].includes(id)
    await shopper.returnFrom(paymentId, 'pending')

    // Ordered with no session, so nothing has told this browser
    await sleep(CONFIRMED)
    assert.equal((await notify({ paymentId })).status, 204)
    assert.equal(await shopper.orders(), 1)
    assert.ok(remembered(orderedId), 'the browser still names the ordered cart')

    const read = await shopper.send('get', '/bff/cart')
    assert.equal(read.status, 200, JSON.stringify(read.body))
    assert.equal(read.text, '', 'no cart')
    assert.ok(!remembered(orderedId), 'the ordered cart is forgotten')

    const added = await shopper.addItem()
    assert.equal(added.status, 201, JSON.stringify(added.body))
    assert.equal(added.body.lineItems.length, 1)
    assert.notEqual(added.body.id, orderedId)
    // The cookie itself: reading the cart would find a signed-in shopper's active cart without it
    assert.ok(remembered(added.body.id), 'the new cart is remembered')
  }
)

test(
  'a return in a browser that did not start the payment learns and changes nothing',
  CASES,
  async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)

    assert.deepEqual(await browser().returnFrom(paymentId, 'failed'), {
      status: 'unknown',
    })
    assert.equal(await shopper.lineItems(), 1)
    assert.equal((await shopper.returnFrom(paymentId, 'paid')).status, 'paid')
  }
)

test(
  'a payment cookie the BFF did not sign settles nothing',
  CASES,
  async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)
    const stranger = browser()
    await stranger.addItem()
    stranger.jar.set('payment-id', encodeURIComponent(paymentId))

    assert.deepEqual(await stranger.returnFrom(paymentId, 'failed'), {
      status: 'unknown',
    })
    assert.equal((await shopper.returnFrom(paymentId, 'paid')).status, 'paid')
  }
)

test(
  "the next shopper of the same browser cannot settle the last one's payment for their cart",
  CASES,
  async () => {
    const shared = browser()
    const paymentId = await startPayment(shared)
    // The first shopper leaves; the next one starts a cart of their own in the same browser
    for (const name of shared.jar.keys()) {
      if (name.startsWith('cart-')) {
        shared.jar.delete(name)
      }
    }
    await shared.addItem('p-2')

    assert.deepEqual(await shared.returnFrom(paymentId, 'paid'), {
      status: 'unknown',
    })
    assert.equal(await shared.lineItems(), 1, "the next shopper's cart stays")
  }
)

test(
  'a payment cookie signed with the session signing key itself is refused',
  CASES,
  async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)
    const stranger = browser()
    await stranger.addItem()
    const cartId = await stranger.cartId()
    const key = process.env.JWT_SIGNING_KEY
    for (const value of [
      `${paymentId}.${createHmac('sha256', key).update(paymentId).digest('base64url')}`,
      `${createHmac('sha256', key).update(`${cartId}.${paymentId}`).digest('base64url')}.${cartId}.${paymentId}`,
    ]) {
      stranger.jar.set('payment-id', encodeURIComponent(value))
      assert.deepEqual(await stranger.returnFrom(paymentId, 'failed'), {
        status: 'unknown',
      })
    }
    assert.equal((await shopper.returnFrom(paymentId, 'paid')).status, 'paid')
  }
)

test('an oversized payment id is refused at the door', CASES, async () => {
  assert.equal((await notify({ paymentId: 'x'.repeat(201) })).status, 400)
})

test('orders are created only by a settled payment', CASES, async () => {
  const shopper = browser()
  await shopper.addItem()

  assert.equal((await shopper.send('post', '/bff/order', {})).status, 404)
  assert.equal(await shopper.lineItems(), 1)
})

test('a status in the notification changes nothing', CASES, async () => {
  const shopper = browser()
  const paymentId = await startPayment(shopper)

  await notify({ paymentId, status: 'paid', result: 'paid' })

  assert.equal(await shopper.lineItems(), 1)
  assert.equal((await shopper.returnFrom(paymentId, 'failed')).status, 'failed')
  assert.equal(await shopper.lineItems(), 1)
})

test(
  'a notification for an unknown payment creates nothing',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.addItem()

    assert.equal(
      (await notify({ paymentId: 'mock-payment-unknown' })).status,
      404
    )
    assert.equal(await shopper.lineItems(), 1)
  }
)

for (const [refusal, refuse] of Object.entries(REFUSALS)) {
  test(
    `a paid payment whose order is refused (${refusal}) orders nothing and has exactly one refund, however often it is settled`,
    CASES,
    async () => {
      const shopper = browser()
      await shopper.signUpAndIn()
      const paymentId = await startPayment(shopper)
      const { id: cartId, grandTotal } = (
        await shopper.send('get', '/bff/cart')
      ).body
      await refuse(shopper)

      assert.equal(
        (await shopper.returnFrom(paymentId, 'paid')).status,
        'unordered'
      )
      // The provider's notification and a reload settle it once more, at once
      const [notified, reloaded] = await Promise.all([
        notify({ paymentId }),
        shopper.returnFrom(paymentId),
      ])
      assert.equal(notified.status, 204)
      assert.equal(reloaded.status, 'unordered')

      assert.equal(await shopper.orders(), 0)
      assert.ok((await shopper.lineItems()) > 0, 'the cart stays')
      assert.deepEqual(refundsOf(paymentId), [
        { paymentId, cartId, amount: grandTotal, kind: 'refunded' },
      ])
    }
  )
}

test(
  "a pending payment refused at the provider's confirmation is refunded once there; the return shows it unordered",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const paymentId = await startPayment(shopper)
    assert.equal(
      (await shopper.returnFrom(paymentId, 'pending')).status,
      'pending'
    )
    await shopper.addItem('p-2')

    // The confirmation settles it in-process, with the shopper gone
    await sleep(CONFIRMED)
    assert.equal(refundsOf(paymentId).length, 1)
    assert.equal((await shopper.returnFrom(paymentId)).status, 'unordered')

    assert.equal(await shopper.orders(), 0)
    assert.equal(refundsOf(paymentId).length, 1)
  }
)

test(
  "the methods offered follow the cart's billing country, each with its name and logo",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.addItem()
    assert.deepEqual(await offered(shopper), ['invoice', 'prepayment'])

    await billTo(shopper, 'FR')
    assert.deepEqual(await offered(shopper), ['prepayment'])

    await billTo(shopper, 'DE')
    const { body } = await shopper.send('get', '/bff/payment/methods')
    assert.deepEqual(
      body.paymentMethods.map(({ id }) => id),
      ['invoice', 'prepayment']
    )
    for (const { name, logo } of body.paymentMethods) {
      assert.ok(name && logo?.startsWith('data:image/svg+xml,'), name)
    }
  }
)

test("the methods offered follow the cart's currency", CASES, async () => {
  const dollars = browser({ 'Accept-Language': 'en-US' })
  const euros = browser({ 'Accept-Language': 'de-DE' })
  for (const shopper of [dollars, euros]) {
    await shopper.addItem()
    await billTo(shopper, 'DE')
  }

  assert.deepEqual(await offered(dollars), ['invoice', 'prepayment'])
  assert.deepEqual(await offered(euros), [
    'invoice',
    'prepayment',
    'direct-debit',
  ])
})

test(
  'no cart, or one billed to a country the provider does not serve, is offered no method',
  CASES,
  async () => {
    const shopper = browser()
    assert.deepEqual(await offered(shopper), [])

    await shopper.addItem()
    // The mock psp serves Europe and the US, not Canada
    await billTo(shopper, 'CA')
    assert.deepEqual(await offered(shopper), [])
  }
)

test(
  "a provider error is answered as a generic error, without the provider's text",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.addItem()
    // The mock psp fails for billing country XX (OUTAGE_COUNTRY)
    await billTo(shopper, 'XX')

    const response = await shopper.send('get', '/bff/payment/methods')
    assert.equal(response.status, 502)
    assert.deepEqual(response.body, { statusCode: 502, message: 'Bad gateway' })
  }
)

test(
  'a method not offered for the cart is refused with 400 and not set',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.addItem()
    await billTo(shopper, 'FR')
    const setMethod = (paymentMethodId, paymentMethodName) =>
      shopper.send('put', '/bff/payment/method', {
        paymentMethodId,
        provider: 'mocked',
        paymentMethodName,
      })

    assert.equal((await setMethod('invoice', 'Invoice')).status, 400)
    // Direct debit takes euros only; this cart is in dollars
    assert.equal(
      (await setMethod('direct-debit', 'SEPA Direct Debit')).status,
      400
    )
    const cart = (await shopper.send('get', '/bff/cart')).body
    assert.equal(cart.paymentInfo?.method, undefined)

    assert.equal((await setMethod('prepayment', 'Prepayment')).status, 200)
  }
)

/** A price of the cart is gone, so its order is refused. */
async function removePrice(shopper) {
  const { status } = await request(server()).post(
    `/bff/mock-commerce/orders/missing-price/${await shopper.cartId()}`
  )
  assert.equal(status, 204)
}

/** Each has the order of a started payment's cart refused once it is paid; the reason the return then answers. */
for (const [reason, refuse] of [
  ['cartChanged', (shopper) => shopper.addItem('p-2')],
  ['missingPrice', removePrice],
]) {
  test(
    `an order refused after payment answers ${reason} and keeps the cart with its checkout data`,
    CASES,
    async () => {
      const shopper = browser()
      const paymentId = await startPayment(shopper)
      await refuse(shopper)
      const before = (await shopper.send('get', '/bff/cart')).body

      const refused = { status: 'unordered', refusal: { reason } }
      assert.deepEqual(await shopper.returnFrom(paymentId, 'paid'), refused)
      // A reload settles it again
      assert.deepEqual(await shopper.returnFrom(paymentId), refused)

      const after = (await shopper.send('get', '/bff/cart')).body
      assert.equal(after.id, before.id)
      assert.deepEqual(after.lineItems, before.lineItems)
      assert.deepEqual(after.shippingAddress, before.shippingAddress)
      assert.deepEqual(after.shippingInfo, before.shippingInfo)
    }
  )
}

test(
  'a missing price found when the notification comes first is still the answer of the return and a reload, with one refund',
  CASES,
  async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)
    await shopper.returnFrom(paymentId, 'pending')
    await removePrice(shopper)

    await sleep(CONFIRMED)
    assert.equal((await notify({ paymentId })).status, 204)
    assert.equal(refundsOf(paymentId).length, 1, 'refunded before the return')

    for (const answer of [
      await shopper.returnFrom(paymentId),
      await shopper.returnFrom(paymentId),
    ]) {
      assert.deepEqual(answer, {
        status: 'unordered',
        refusal: { reason: 'missingPrice' },
      })
    }
    assert.equal(refundsOf(paymentId).length, 1)
  }
)

test(
  'a cart already ordered cannot be paid again from a tab that still has it, and its payment answers its order',
  CASES,
  async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)
    const cartCookies = [...shopper.jar].filter(([n]) => n.startsWith('cart-'))
    assert.ok(cartCookies.length > 0)
    const { orderId } = await shopper.returnFrom(paymentId, 'paid')
    for (const [name, value] of cartCookies) {
      shopper.jar.set(name, value)
    }

    const again = await shopper.returnFrom(paymentId, 'paid')
    assert.deepEqual(again, { status: 'paid', orderId })

    for (const [name, value] of cartCookies) {
      shopper.jar.set(name, value)
    }
    const started = await shopper.send('post', '/bff/payment/initiate')
    assert.equal(started.status, 404)
  }
)

test(
  'payment does not start without a delivery method, and the refusal names it',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.addItem()
    await readyToPay(shopper.send)
    await shopper.send('put', '/bff/cart/shipping-method', {
      shippingMethodId: '',
    })

    const response = await shopper.send('post', '/bff/payment/initiate')

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'checkoutIncomplete')
    assert.deepEqual(response.body.details, { missing: ['shippingMethod'] })
    assert.equal(shopper.jar.has('payment-id'), false)
  }
)

test(
  'payment does not start with a method no longer offered for the cart, nor without one',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.addItem()
    const initiate = () => shopper.send('post', '/bff/payment/initiate')
    const refusal = {
      statusCode: 400,
      message: 'Bad request',
      reason: 'paymentMethodNotOffered',
    }
    assert.deepEqual((await initiate()).body, {
      ...refusal,
      reason: 'checkoutIncomplete',
      details: {
        missing: ['shippingAddress', 'shippingMethod', 'paymentMethod'],
      },
    })

    await readyToPay(shopper.send)
    await billTo(shopper, 'DE')
    const chosen = await shopper.send('put', '/bff/payment/method', {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body))
    // Invoice is not offered for France
    await billTo(shopper, 'FR')
    const refused = await initiate()
    assert.equal(refused.status, 400)
    assert.deepEqual(refused.body, refusal)

    await shopper.send('put', '/bff/payment/method', {
      paymentMethodId: 'prepayment',
      provider: 'mocked',
      paymentMethodName: 'Prepayment',
    })
    assert.equal((await initiate()).status, 201)
  }
)
