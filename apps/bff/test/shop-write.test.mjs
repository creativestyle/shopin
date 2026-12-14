// What the shopper writes to the cart, through the built BFF on the mock: its lines, with totals recalculated and
// writes checked against a cart version refused once the cart moved on; and a field, saved, read back, and only the
// fields the commerce integration declares writable.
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
    delete: async (path, body) => send('delete', path, await csrf(), body),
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

const totalsOf = ({ body }) => ({
  lines: body.lineItems.map(({ productId, quantity }) => ({
    productId,
    quantity,
  })),
  itemCount: body.itemCount,
  subtotal: body.subtotal.regularPriceInCents,
})

// The mock prices every line at 10.00
async function shopperWithLine(quantity = 1) {
  const shopper = browser()
  const added = await shopper.post('/bff/cart/items', {
    productId: 'line-a',
    variantId: '1',
    quantity,
  })
  assert.equal(added.status, 201)
  return { shopper, cart: added.body, lineItemId: added.body.lineItems[0].id }
}

test(
  'adding a line answers the cart with its totals recalculated',
  CASES,
  async () => {
    const { shopper } = await shopperWithLine(2)

    const added = await shopper.post('/bff/cart/items', {
      productId: 'line-b',
      variantId: '2',
      quantity: 1,
    })

    assert.equal(added.status, 201)
    assert.deepEqual(totalsOf(added), {
      lines: [
        { productId: 'line-a', quantity: 2 },
        { productId: 'line-b', quantity: 1 },
      ],
      itemCount: 3,
      subtotal: 3000,
    })
  }
)

test(
  'changing a quantity answers the cart with its totals recalculated',
  CASES,
  async () => {
    const { shopper, lineItemId } = await shopperWithLine()

    const changed = await shopper.put('/bff/cart/items', {
      lineItemId,
      quantity: 3,
    })

    assert.equal(changed.status, 200)
    assert.deepEqual(totalsOf(changed), {
      lines: [{ productId: 'line-a', quantity: 3 }],
      itemCount: 3,
      subtotal: 3000,
    })
  }
)

// A second line stays, so a removed line differs from a brand-new cart
async function shopperWithTwoLines() {
  const { shopper, lineItemId } = await shopperWithLine(2)
  const added = await shopper.post('/bff/cart/items', {
    productId: 'line-b',
    variantId: '2',
    quantity: 1,
  })
  assert.equal(added.status, 201)
  return { shopper, lineItemId }
}
const lineBOnly = {
  lines: [{ productId: 'line-b', quantity: 1 }],
  itemCount: 1,
  subtotal: 1000,
}

test('quantity 0 removes the line', CASES, async () => {
  const { shopper, lineItemId } = await shopperWithTwoLines()

  const changed = await shopper.put('/bff/cart/items', {
    lineItemId,
    quantity: 0,
  })

  assert.equal(changed.status, 200)
  assert.deepEqual(totalsOf(changed), lineBOnly)
})

test(
  'removing a line answers the cart with its totals recalculated',
  CASES,
  async () => {
    const { shopper, lineItemId } = await shopperWithTwoLines()

    const removed = await shopper.delete('/bff/cart/items', { lineItemId })

    assert.equal(removed.status, 200)
    assert.deepEqual(totalsOf(removed), lineBOnly)
  }
)

// Each write moves the cart on, so the version read before it is stale afterwards
async function shopperWithStaleVersion() {
  const { shopper, cart, lineItemId } = await shopperWithLine()
  const moved = await shopper.put('/bff/cart/items', {
    lineItemId,
    quantity: 2,
  })
  assert.equal(moved.status, 200)
  return { shopper, lineItemId, stale: cart.version, now: totalsOf(moved) }
}

test(
  'an add checked against an older cart version is refused with 409, the cart unchanged',
  CASES,
  async () => {
    const { shopper, stale, now } = await shopperWithStaleVersion()

    const refused = await shopper.post('/bff/cart/items', {
      productId: 'line-b',
      variantId: '2',
      quantity: 1,
      version: stale,
    })

    assert.equal(refused.status, 409)
    assert.deepEqual(totalsOf(await shopper.get('/bff/cart')), now)
  }
)

test(
  'a quantity change checked against an older cart version is refused with 409, the cart unchanged',
  CASES,
  async () => {
    const { shopper, lineItemId, stale, now } = await shopperWithStaleVersion()

    const refused = await shopper.put('/bff/cart/items', {
      lineItemId,
      quantity: 5,
      version: stale,
    })

    assert.equal(refused.status, 409)
    assert.deepEqual(totalsOf(await shopper.get('/bff/cart')), now)
  }
)

test(
  'a removal checked against an older cart version is refused with 409, the cart unchanged',
  CASES,
  async () => {
    const { shopper, lineItemId, stale, now } = await shopperWithStaleVersion()

    const refused = await shopper.delete('/bff/cart/items', {
      lineItemId,
      version: stale,
    })

    assert.equal(refused.status, 409)
    assert.deepEqual(totalsOf(await shopper.get('/bff/cart')), now)
  }
)

test(
  'an unknown variant is refused with 400, the cart unchanged',
  CASES,
  async () => {
    const { shopper, cart } = await shopperWithLine()

    const refused = await shopper.post('/bff/cart/items', {
      productId: 'line-b',
      variantId: 'no-such-variant',
      quantity: 1,
    })

    assert.equal(refused.status, 400)
    assert.deepEqual(
      totalsOf(await shopper.get('/bff/cart')),
      totalsOf({ body: cart })
    )
  }
)
