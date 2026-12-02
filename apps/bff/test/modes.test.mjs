// The built BFF on the shop config setup last wrote (the committed one: every category on the mock), booted
// in-process: no commercetools, Contentful or Algolia variable is set, nothing is stubbed. What it expects comes
// from that config. Run after `nest build` (npm run test:boot).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import request from 'supertest'

const key = () => randomBytes(32).toString('base64')
for (const name of Object.keys(process.env)) {
  if (/^(COMMERCETOOLS|CONTENTFUL|ALGOLIA)_/.test(name)) {
    delete process.env[name]
  }
}
Object.assign(process.env, {
  JWT_ENCRYPTION_KEY: key(),
  JWT_SIGNING_KEY: key(),
  CSRF_TOKEN_ENCRYPTION_KEY: key(),
  CSRF_TOKEN_SIGNING_KEY: key(),
  FRONTEND_URL: 'http://localhost:3000',
  BFF_RATE_LIMIT_ENABLED: 'false',
  LOG_LEVEL: 'silent',
})

const { AppModule } = await import('../dist/app.module.js')
const { SHOP_INTEGRATIONS } = await import('../dist/shop/shop.js')
const { config } = await import('@config/shop')
const CATEGORIES = ['commerce', 'search', 'cms', 'psp', 'auth']
const configured = (category) => [config[category] ?? []].flat()
/** What serves each category without a choice: the config's first (default) integration, or none. */
const DEFAULTS = Object.fromEntries(
  CATEGORIES.map((category) => [category, configured(category)[0] ?? null])
)
const CSRF_HEADER = 'X-CSRF-Token'

let app
before(async () => {
  app = await NestFactory.create(AppModule, { logger: false })
  app.use(cookieParser())
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

test('every configured integration resolves once, at start', () => {
  assert.deepEqual(
    SHOP_INTEGRATIONS.all.map(
      ({ id, integration }) => `${integration.descriptor.category}:${id}`
    ),
    CATEGORIES.flatMap((category) =>
      configured(category).map((id) => `${category}:${id}`)
    )
  )
})

test('a client cannot choose integrations the shop does not offer: header and cookie are ignored', async () => {
  const wiring = await import('@config/shop')
  // with the demo off no client can choose at all
  assert.equal(wiring.readSelection === undefined, !config.demo)

  const response = await request(app.getHttpServer())
    .get('/bff/capabilities')
    .set(
      'X-Integrations',
      'commercetools_algolia_contentful_mock_commercetools'
    )
    .set(
      'Cookie',
      'integrations=commercetools.algolia.contentful.mock.commercetools'
    )
    .expect(200)
  // Algolia is installed in neither committed config: the defaults serve
  assert.equal(response.body.selection, 'shop')
  assert.equal(response.body.integrations.commerce, DEFAULTS.commerce)
  assert.equal(response.body.integrations.auth, DEFAULTS.auth)
})

test("capabilities report the config's default for every category", async () => {
  const response = await request(app.getHttpServer())
    .get('/bff/capabilities')
    .expect(200)
  assert.deepEqual(response.body, {
    demo: config.demo,
    selection: 'shop',
    integrations: DEFAULTS,
  })
})

/** A browser's cookie jar: the BFF's cookies are Secure, which supertest's agent does not send over http. */
function browser() {
  const jar = new Map()
  const received = []
  const keep = (response) => {
    received.push(...(response.headers['set-cookie'] ?? []))
    for (const cookie of response.headers['set-cookie'] ?? []) {
      const [pair] = cookie.split(';')
      const [name, value] = pair.split('=')
      jar.set(name, value)
    }
    return response
  }
  const cookies = () => [...jar].map(([n, v]) => `${n}=${v}`).join('; ')
  const server = app.getHttpServer()
  return {
    received,
    get: (path) =>
      request(server).get(path).set('Cookie', cookies()).then(keep),
    post: (path, csrf, body) =>
      request(server)
        .post(path)
        .set('Cookie', cookies())
        .set(CSRF_HEADER, csrf)
        .send(body)
        .then(keep),
  }
}

/** A fresh browser with its CSRF token, and a verified mock customer it can sign in as. */
async function shopperWithAccount() {
  const shopper = browser()
  const csrfResponse = await shopper.get('/bff/csrf/token')
  assert.equal(csrfResponse.status, 200)
  const csrf = csrfResponse.body.token
  const email = `modes-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`
  const password = 'Secret123!'
  const registered = await shopper.post('/bff/auth/register', csrf, {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password,
    acceptTerms: true,
  })
  assert.equal(registered.status, 200)
  const confirmed = await shopper.post('/bff/auth/confirm-email', csrf, {
    tokenValue: registered.body.emailToken,
  })
  assert.equal(confirmed.status, 200)
  const signIn = async () => {
    const signedIn = await shopper.post('/bff/auth/login', csrf, {
      email,
      password,
    })
    assert.equal(signedIn.status, 200)
  }
  return { shopper, csrf, email, password, signIn }
}

test('sign-up, confirmation and sign-in run on the mock, end to end', async () => {
  const { shopper, email, signIn } = await shopperWithAccount()
  await signIn()

  const me = await shopper.get('/bff/customer/me')
  assert.equal(me.status, 200)
  assert.equal(me.body.email, email)
  assert.match(me.body.id, /^mock-customer-/)
})

test("the guest's cart survives sign-in", async () => {
  const { shopper, csrf, signIn } = await shopperWithAccount()
  const added = await shopper.post('/bff/cart/items', csrf, {
    productId: 'boot-product',
    variantId: 'boot-variant',
    quantity: 2,
  })
  assert.equal(added.status, 201)

  await signIn()

  const cart = await shopper.get('/bff/cart')
  assert.equal(cart.status, 200)
  assert.deepEqual(
    cart.body.lineItems.map(({ productId, quantity }) => [productId, quantity]),
    [['boot-product', 2]]
  )
})

test('the browser gets one HttpOnly session cookie, and never a provider token', async () => {
  const { shopper, csrf, signIn } = await shopperWithAccount()
  await shopper.post('/bff/cart/items', csrf, { productId: 'boot-product' })
  await signIn()

  const set = shopper.received.filter(
    (c) => !/Expires=Thu, 01 Jan 1970/.test(c)
  )
  const names = [...new Set(set.map((c) => c.split('=')[0]))].sort()
  // the cart and wishlist cookies keep their names from before the session cookie
  assert.deepEqual(
    names.filter((n) => !/^(cart|wishlist)-(guest|logged)(-|$)/.test(n)),
    ['csrf_token', 'session']
  )
  assert.ok(names.some((n) => n.startsWith('cart-')))
  const session = set.filter((c) => c.startsWith('session=')).at(-1)
  assert.match(session, /; HttpOnly/)
  assert.match(session, /; SameSite=Strict/)
  const value = session.split(';')[0].slice('session='.length)
  assert.match(value, /^\d+_mock\.[\w-]+(\.[\w-]*)+$/)
  // `<access expiry>_<auth id>.<JWE>`: no part of it reads as the session's content
  for (const part of value.split('.')) {
    assert.doesNotMatch(
      Buffer.from(part, 'base64url').toString(),
      /accessToken|refreshToken|vault/
    )
  }
})

test('sign-out ends the session', async () => {
  const { shopper, email, signIn } = await shopperWithAccount()
  await signIn()
  assert.equal((await shopper.get('/bff/customer/me')).body.email, email)

  // sign-in rotates the CSRF token; the storefront fetches a new one
  const fresh = await shopper.get('/bff/csrf/token')
  const signedOut = await shopper.post('/bff/auth/logout', fresh.body.token, {})
  assert.equal(signedOut.status, 200)

  // a guest gets no customer (null)
  const after = await shopper.get('/bff/customer/me')
  assert.equal(after.status, 200)
  assert.equal(after.body.email, undefined)
})

test('search falls back to the mock commerce product search', async () => {
  const response = await request(app.getHttpServer())
    .get('/bff/productSearch')
    .query({ query: 'shirt' })
    .expect(200)
  assert.ok(response.body.total > 0)
})
