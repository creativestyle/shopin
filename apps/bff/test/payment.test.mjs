// Payment by redirect and return on the built BFF, mock commerce and mock psp: payment starts only for the caller's
// own cart, and an order exists only once the payment integration says the cart is paid, whether the shopper's
// return or the provider's notification asks first.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import request from 'supertest'
import { onlyTheMock } from './support/mock-shop.mjs'

const key = () => randomBytes(32).toString('base64')
Object.assign(process.env, {
  JWT_ENCRYPTION_KEY: key(),
  JWT_SIGNING_KEY: key(),
  CSRF_TOKEN_ENCRYPTION_KEY: key(),
  CSRF_TOKEN_SIGNING_KEY: key(),
  FRONTEND_URL: 'http://localhost:3000',
  BFF_RATE_LIMIT_ENABLED: 'false',
  LOG_LEVEL: 'silent',
})

const wiring = createRequire(import.meta.url)('@config/shop')
const CASES = onlyTheMock(wiring, ['commerce', 'psp', 'auth'])
const { AppModule } = CASES.skip ? {} : await import('../dist/app.module.js')
// The mock psp's pending payment turns paid after 3 s (PENDING_CONFIRMATION_MS)
const CONFIRMED = 3500

let app
before(async () => {
  if (CASES.skip) {
    return
  }
  app = await NestFactory.create(AppModule, { logger: false })
  app.use(cookieParser())
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

/** A browser with its own cookies. */
function browser() {
  const jar = new Map()
  const send = async (method, path, body) => {
    const cookies = () => [...jar].map(([n, v]) => `${n}=${v}`).join('; ')
    const keep = (response) => {
      for (const cookie of response.headers['set-cookie'] ?? []) {
        const [name, value] = cookie.split(';')[0].split('=')
        jar.set(name, value)
      }
      return response
    }
    const csrf =
      method === 'get'
        ? ''
        : keep(
            await request(app.getHttpServer())
              .get('/bff/csrf/token')
              .set('Cookie', cookies())
          ).body.token
    return keep(
      await request(app.getHttpServer())
        [method](path)
        .set('Cookie', cookies())
        .set('X-CSRF-Token', csrf)
        .send(body)
    )
  }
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

/** A cart with one item and a payment method, payment started: the payment id from the link. */
async function startPayment(shopper, body) {
  await shopper.addItem()
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  const response = await shopper.send('post', '/bff/payment/initiate', body)
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body.paymentLink.split('/').pop()
}

const notify = (body) =>
  request(app.getHttpServer()).post('/bff/payment/notify').send(body)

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
})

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
  'a return in a browser that did not start the payment learns and changes nothing',
  CASES,
  async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)

    assert.deepEqual(await browser().returnFrom(paymentId, 'failed'), {
      status: 'pending',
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
      status: 'pending',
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
      status: 'pending',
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
        status: 'pending',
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

test(
  'a cart changed after payment started is not ordered for the amount paid',
  CASES,
  async () => {
    const shopper = browser()
    const paymentId = await startPayment(shopper)
    await shopper.addItem('p-2')

    assert.equal(
      (await shopper.returnFrom(paymentId, 'paid')).status,
      'unordered'
    )
    assert.equal(await shopper.lineItems(), 2)
  }
)
