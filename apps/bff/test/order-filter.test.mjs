// The order list's filters on the built BFF and the mock: by order number and by status, only the caller's own
// orders, page size and total kept, and 400 for a value the contract does not take.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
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

/** A signed-in shopper with its own cookies. */
async function shopper() {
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
  const email = `orders-${randomBytes(4).toString('hex')}@example.com`
  const password = 'Secret123!'
  const { body } = await send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password,
    acceptTerms: true,
  })
  await send('post', '/bff/auth/confirm-email', { tokenValue: body.emailToken })
  await send('post', '/bff/auth/login', { email, password })

  return {
    /** One item paid in full on return: the order as the detail route reads it. */
    placeOrder: async () => {
      await send('post', '/bff/cart/items', { productId: 'p-1' })
      await send('put', '/bff/payment/method', {
        paymentMethodId: 'invoice',
        provider: 'mocked',
        paymentMethodName: 'Invoice',
      })
      const started = await send('post', '/bff/payment/initiate', {})
      assert.equal(started.status, 201, JSON.stringify(started.body))
      const paymentId = started.body.paymentLink.split('/').pop()
      const back = await send('post', '/bff/payment/return', {
        paymentId,
        params: { result: 'paid' },
      })
      assert.equal(back.body.status, 'paid')
      return (await send('get', `/bff/order/${back.body.orderId}`)).body
    },
    orders: (query) => send('get', `/bff/order?${new URLSearchParams(query)}`),
  }
}

const ids = (response) => response.body.orders.map(({ id }) => id)

test(
  'filters the own orders by number and status, page by page',
  CASES,
  async () => {
    const ada = await shopper()
    const first = await ada.placeOrder()
    const second = await ada.placeOrder()
    const other = await shopper()
    await other.placeOrder()

    const byNumber = await ada.orders({ orderNumber: first.orderNumber })
    assert.equal(byNumber.status, 200)
    assert.deepEqual(ids(byNumber), [first.id])
    assert.equal(byNumber.body.total, 1)
    // The list shows the order's own number, not its id
    assert.deepEqual(ids(await ada.orders({ orderNumber: first.id })), [])

    assert.deepEqual(ids(await ada.orders({ status: 'Open' })), [
      second.id,
      first.id,
    ])
    const cancelled = await ada.orders({ status: 'Cancelled' })
    assert.deepEqual([ids(cancelled), cancelled.body.total], [[], 0])
    const both = await ada.orders({
      orderNumber: second.orderNumber,
      status: 'Open',
    })
    assert.deepEqual(ids(both), [second.id])

    const page = await ada.orders({ status: 'Open', limit: 1, offset: 1 })
    assert.deepEqual(
      { ids: ids(page), total: page.body.total },
      { ids: [first.id], total: 2 }
    )
    assert.deepEqual([page.body.limit, page.body.offset], [1, 1])
  }
)

test("never lists another customer's order", CASES, async () => {
  const ada = await shopper()
  const order = await ada.placeOrder()
  const other = await shopper()

  for (const orderNumber of [order.orderNumber, order.id]) {
    const found = await other.orders({ orderNumber })
    assert.deepEqual([ids(found), found.body.total], [[], 0])
  }
})

test(
  'answers 400 for an unknown status or an order number it cannot take',
  CASES,
  async () => {
    const ada = await shopper()

    for (const query of [
      { status: 'Bogus' },
      { status: 'open' },
      { orderNumber: ' ' },
      { orderNumber: '1'.repeat(101) },
      { orderNumber: 'a\tb' },
      { withReturns: 'yes' },
    ]) {
      assert.equal(
        (await ada.orders(query)).status,
        400,
        new URLSearchParams(query).toString()
      )
    }
  }
)
