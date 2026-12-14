// Maintenance mode on the built BFF, mock commerce and mock psp: while MAINTENANCE_MODE is true no payment starts,
// and a payment started before the switch still ends as an order. The switch is read at start, so the open and
// the closed shop are two BFFs over the same in-memory mock.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import request from 'supertest'
import { onlyTheMock } from './support/mock-shop.mjs'
import { browser } from './support/browser.mjs'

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
const CASES = onlyTheMock(wiring, ['commerce', 'psp'])
const { AppModule } = CASES.skip ? {} : await import('../dist/app.module.js')

/** A BFF started with MAINTENANCE_MODE set to `mode`. */
async function start(mode) {
  process.env.MAINTENANCE_MODE = mode
  try {
    const app = await NestFactory.create(AppModule, {
      logger: false,
      // A failed start rejects here instead of ending the process
      abortOnError: false,
    })
    app.use(cookieParser())
    app.setGlobalPrefix('bff')
    await app.init()
    return app
  } finally {
    delete process.env.MAINTENANCE_MODE
  }
}

let open
let closed
before(async () => {
  if (CASES.skip) {
    return
  }
  open = await start('')
  closed = await start('true')
})
after(() => Promise.all([open?.close(), closed?.close()]))

/** A browser on `app`; `jar` makes it the same shopper as another one. */
function shopper(app, jar) {
  const { send, jar: cookies } = browser(() => app.getHttpServer(), jar)
  return {
    jar: cookies,
    send,
    lineItems: async () =>
      (await send('get', '/bff/cart')).body?.lineItems?.length ?? 0,
    /** Back from the pretend page with the shopper's choice there. */
    returnFrom: async (paymentId, result) =>
      (
        await send('post', '/bff/payment/return', {
          paymentId,
          params: { result },
        })
      ).body,
  }
}

/** One shopper's browser on the open shop and on the closed one, a cart with one item and a payment method. */
async function shopperReadyToPay() {
  const atOpen = shopper(open)
  const atClosed = shopper(closed, atOpen.jar)
  await atOpen.send('post', '/bff/cart/items', { productId: 'p-1' })
  await atOpen.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  return { atOpen, atClosed }
}

test('no payment starts during maintenance', CASES, async () => {
  const { atOpen, atClosed } = await shopperReadyToPay()

  const response = await atClosed.send('post', '/bff/payment/initiate')

  assert.equal(response.status, 503)
  assert.equal(await atOpen.lineItems(), 1, 'the cart is still there to pay')
  // No payment was started: the cart pays as usual once the shop is open
  assert.equal((await atOpen.send('post', '/bff/payment/initiate')).status, 201)
})

test(
  'a payment started before maintenance still ends as an order',
  CASES,
  async () => {
    const { atOpen, atClosed } = await shopperReadyToPay()
    const { body } = await atOpen.send('post', '/bff/payment/initiate')
    const paymentId = body.paymentLink.split('/').pop()

    const back = await atClosed.returnFrom(paymentId, 'paid')
    assert.equal(back.status, 'paid')
    assert.match(back.orderId, /^mock-order-/)
    assert.equal(await atOpen.lineItems(), 0)
    // The provider's notification is answered, not refused
    const notify = await request(closed.getHttpServer())
      .post('/bff/payment/notify')
      .send({ paymentId })
    assert.equal(notify.status, 204)
  }
)

test('a MAINTENANCE_MODE it cannot read stops the start', CASES, async () => {
  await assert.rejects(start('ture'), /MAINTENANCE_MODE/)
})
