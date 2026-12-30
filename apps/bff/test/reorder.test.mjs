// Order again on the built BFF, mock commerce, psp and auth: a customer's order goes back into their active cart,
// line by line with its variant and quantity, but for the lines the shop no longer sells or has in stock; another
// shopper's order is not found.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import request from 'supertest'
import { readyToPay } from './support/browser.mjs'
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

// The mock commerce's fixtures: no longer sold, and a product whose variant 1 has stock and variant 2 none
const DISCONTINUED = 'e2e-discontinued-product'
const LIMITED_STOCK = 'e2e-limited-stock-product'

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
    send,
    lines: async () =>
      ((await send('get', '/bff/cart')).body?.lineItems ?? []).map(
        ({ productId, variantId, quantity }) => ({
          productId,
          variantId,
          quantity,
        })
      ),
    reorder: (orderId) => send('post', `/bff/order/${orderId}/reorder`),
    signUpAndIn: async () => {
      const email = `reorder-${randomBytes(4).toString('hex')}@example.com`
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

/** The shopper's order of these lines, paid by invoice: its id. */
async function order(shopper, lines) {
  for (const line of lines) {
    const added = await shopper.send('post', '/bff/cart/items', line)
    assert.equal(added.status, 201, JSON.stringify(added.body))
  }
  await readyToPay(shopper.send)
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  const started = await shopper.send('post', '/bff/payment/initiate', {})
  assert.equal(started.status, 201, JSON.stringify(started.body))
  const { body } = await shopper.send('post', '/bff/payment/return', {
    paymentId: started.body.paymentLink.split('/').pop(),
    params: { result: 'paid' },
  })
  assert.equal(body.status, 'paid', JSON.stringify(body))
  return body.orderId
}

const SOLD_LINES = [
  { productId: 'p-1', variantId: '2', quantity: 3 },
  { productId: LIMITED_STOCK, variantId: '1', quantity: 2 },
]

test(
  "a customer's order goes back into the active cart, but for the lines no longer sold or in stock",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const orderId = await order(shopper, [
      SOLD_LINES[0],
      { productId: DISCONTINUED, variantId: '1', quantity: 1 },
      SOLD_LINES[1],
      { productId: LIMITED_STOCK, variantId: '2', quantity: 1 },
    ])
    assert.deepEqual(await shopper.lines(), [], 'the ordered cart is gone')

    const response = await shopper.reorder(orderId)

    assert.equal(response.status, 201, JSON.stringify(response.body))
    assert.deepEqual(response.body.leftOut, [
      { name: `Mock Product ${DISCONTINUED}`, reason: 'not-sold' },
      { name: `Mock Product ${LIMITED_STOCK}`, reason: 'out-of-stock' },
    ])
    assert.equal(response.body.addedCount, SOLD_LINES.length)
    assert.deepEqual(
      response.body.cart.lineItems.map(
        ({ productId, variantId, quantity }) => ({
          productId,
          variantId,
          quantity,
        })
      ),
      SOLD_LINES
    )
    assert.deepEqual(await shopper.lines(), SOLD_LINES, 'the active cart')
  }
)

test(
  "a customer's order joins the lines already in the active cart",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const orderId = await order(shopper, [SOLD_LINES[0]])
    const kept = { productId: 'p-9', variantId: '1', quantity: 1 }
    await shopper.send('post', '/bff/cart/items', kept)

    const response = await shopper.reorder(orderId)

    assert.equal(response.status, 201, JSON.stringify(response.body))
    assert.deepEqual(response.body.leftOut, [])
    assert.equal(response.body.addedCount, 1)
    assert.deepEqual(await shopper.lines(), [kept, SOLD_LINES[0]])
  }
)

test(
  "a reorder fills a variant's cart line only up to the most one line takes",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const shirt = { productId: 'p-1', variantId: '1' }
    const orderId = await order(shopper, [
      { ...shirt, quantity: 60 },
      { productId: 'p-2', variantId: '1', quantity: 1 },
    ])
    await shopper.send('post', '/bff/cart/items', { ...shirt, quantity: 60 })

    const first = await shopper.reorder(orderId)
    const second = await shopper.reorder(orderId)

    assert.equal(first.status, 201, JSON.stringify(first.body))
    const limited = [{ name: 'Mock Product p-1', reason: 'quantity-limit' }]
    assert.equal(first.body.addedCount, 2, 'the shirts in part')
    assert.deepEqual(first.body.leftOut, limited)
    assert.equal(second.body.addedCount, 1, 'no shirt')
    assert.deepEqual(second.body.leftOut, limited)
    const shirts = (await shopper.lines()).filter(
      (line) => line.productId === shirt.productId
    )
    assert.equal(
      shirts.reduce((sum, line) => sum + line.quantity, 0),
      99
    )
  }
)

test(
  'an order of lines no longer sold adds nothing and says so',
  CASES,
  async () => {
    const shopper = browser()
    await shopper.signUpAndIn()
    const orderId = await order(shopper, [
      { productId: DISCONTINUED, variantId: '1', quantity: 1 },
    ])

    const response = await shopper.reorder(orderId)

    assert.equal(response.status, 201, JSON.stringify(response.body))
    assert.equal(response.body.addedCount, 0)
    assert.deepEqual(response.body.leftOut, [
      { name: `Mock Product ${DISCONTINUED}`, reason: 'not-sold' },
    ])
    assert.deepEqual(response.body.cart.lineItems, [])
  }
)

test(
  "another shopper's order is not found and changes nothing",
  CASES,
  async () => {
    const owner = browser()
    await owner.signUpAndIn()
    const orderId = await order(owner, SOLD_LINES)

    const customer = browser()
    await customer.signUpAndIn()
    const guest = browser()
    for (const other of [customer, guest]) {
      assert.equal((await other.reorder(orderId)).status, 404)
      assert.deepEqual(await other.lines(), [])
    }
    assert.equal((await owner.reorder('mock-order-unknown')).status, 404)
    assert.deepEqual(await owner.lines(), [])
  }
)

test('a reorder without a CSRF token is refused', CASES, async () => {
  const response = await request(app.getHttpServer()).post(
    '/bff/order/mock-order-unknown/reorder'
  )

  assert.equal(response.status, 403)
})
