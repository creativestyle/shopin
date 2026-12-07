// A field the shopper sets on the cart, through the built BFF on the mock: saved, read back, and only the fields the
// commerce integration declares writable.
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
const CASES = onlyTheMock(wiring, ['commerce', 'cms', 'psp', 'auth'])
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

function browser() {
  const jar = new Map()
  const keep = (response) => {
    for (const cookie of response.headers['set-cookie'] ?? []) {
      const [name, value] = cookie.split(';')[0].split('=')
      jar.set(name, value)
    }
    return response
  }
  const send = (method, path, csrf, body) =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', [...jar].map(([n, v]) => `${n}=${v}`).join('; '))
      .set('X-CSRF-Token', csrf ?? '')
      .send(body)
      .then(keep)
  const csrf = async () => (await send('get', '/bff/csrf/token')).body.token
  return {
    get: (path) => send('get', path),
    post: async (path, body) => send('post', path, await csrf(), body),
    put: async (path, body) => send('put', path, await csrf(), body),
    putWithoutCsrf: (path, body) => send('put', path, undefined, body),
  }
}

async function shopperWithCart() {
  const shopper = browser()
  const added = await shopper.post('/bff/cart/items', {
    productId: 'shop-write-product',
    quantity: 1,
  })
  assert.equal(added.status, 201)
  return shopper
}

test(
  'a field the shopper sets on the cart is saved and read back',
  CASES,
  async () => {
    const shopper = await shopperWithCart()

    const saved = await shopper.put('/bff/cart/fields', {
      fields: { giftMessage: 'Happy birthday' },
    })

    assert.equal(saved.status, 200)
    assert.deepEqual(saved.body.fields, { giftMessage: 'Happy birthday' })
    const cart = await shopper.get('/bff/cart')
    assert.deepEqual(cart.body.fields, { giftMessage: 'Happy birthday' })
  }
)

test(
  'a field the integration does not declare writable is refused, and the cart keeps its fields',
  CASES,
  async () => {
    const shopper = await shopperWithCart()
    await shopper.put('/bff/cart/fields', {
      fields: { giftMessage: 'Happy birthday' },
    })

    const refused = await shopper.put('/bff/cart/fields', {
      fields: { giftMessage: 'Changed', paid: true },
    })

    assert.equal(refused.status, 400)
    assert.equal(refused.body.reason, 'notWritable')
    const cart = await shopper.get('/bff/cart')
    assert.deepEqual(cart.body.fields, { giftMessage: 'Happy birthday' })
  }
)

test('setting cart fields needs the CSRF token', CASES, async () => {
  const shopper = await shopperWithCart()

  const refused = await shopper.putWithoutCsrf('/bff/cart/fields', {
    fields: { giftMessage: 'Happy birthday' },
  })

  assert.equal(refused.status, 403)
  const cart = await shopper.get('/bff/cart')
  assert.equal(cart.body.fields, undefined)
})
