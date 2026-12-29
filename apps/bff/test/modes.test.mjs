// The built BFF on the shop config setup last wrote (the committed one: every category on the mock), booted
// in-process, nothing stubbed. What it expects comes from that config. A configured vendor gets the E2E stack's
// stand-in values, so it boots and nothing reaches a real project (not even with credentials in the root .env).
// Run after `nest build` (npm run test:boot).
//
// Which cases run on which config:
// - every config: the stand-ins, start-up resolution, choosing integrations, capabilities, a first visit's cookies
// - commerce and auth on the mock (the committed config): sign-up and sign-in, the guest cart, the session cookie
//   after sign-in, sign-out
// - commerce on the mock and no search integration: search through the commerce's own product search, by a
//   product's name or its search keywords in the request's language
// - commerce on the mock: the store config offers sign-in exactly when the config serves auth
// A case that needs the mock where the config serves a vendor is reported as skipped, with the categories it needs:
// against the stand-ins it could only fail.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import request from 'supertest'
import { useStandIns } from './support/stand-ins.cjs'

const key = () => randomBytes(32).toString('base64')
const { installed } = await import('@config/shop')
const STAND_INS = useStandIns(installed)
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
const { CATEGORIES } = await import('@core/integration-kit')
// An entry is an id, or { use, options } when the config gives the integration options
const configured = (category) =>
  [config[category] ?? []]
    .flat()
    .map((choice) => (typeof choice === 'object' ? choice.use : choice))
/** What serves each category without a choice: the config's first (default) integration, or none. */
const DEFAULTS = Object.fromEntries(
  CATEGORIES.map((category) => [category, configured(category)[0] ?? null])
)
const CSRF_HEADER = 'X-CSRF-Token'

/** Run only where the config's default for each category is the mock (else skipped, saying why). */
const onTheMock = (...categories) => {
  const served = categories.filter((category) => DEFAULTS[category] !== 'mock')
  return served.length
    ? {
        skip: `needs the mock for ${served.map((c) => `${c} (configured: ${DEFAULTS[c] ?? 'none'})`).join(', ')}`,
      }
    : {}
}

let app
before(async () => {
  app = await NestFactory.create(AppModule, { logger: false })
  app.use(cookieParser())
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

test('a configured vendor runs on the stand-ins, never on credentials from the root .env', async () => {
  const { ConfigService } = await import('@nestjs/config')
  const configService = app.get(ConfigService)
  for (const [name, value] of Object.entries(STAND_INS)) {
    assert.equal(configService.get(name), value, name)
  }
})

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
    .set('X-Integrations', 'acme_finder_pages_mock_acme')
    .set('Cookie', 'integrations=acme.finder.pages.mock.acme')
    .expect(200)
  // no integration of these names is installed: the defaults serve
  assert.equal(response.body.selection, 'shop')
  assert.equal(response.body.integrations.commerce, DEFAULTS.commerce)
  assert.equal(response.body.integrations.auth, DEFAULTS.auth)
})

test("capabilities report the config's default for every category", async () => {
  const response = await request(app.getHttpServer())
    .get('/bff/capabilities')
    .expect(200)
  const { unavailable, ...served } = response.body
  assert.deepEqual(served, {
    demo: config.demo,
    selection: 'shop',
    integrations: DEFAULTS,
    leftOut: {},
  })
  // Only a vendor without a URL variable may be: its stand-ins reach its real host, which may reject them. A URL
  // variable's stand-in is a dead URL (no answer, never a rejection), and an integration without variables checks nothing
  const mayReject = CATEGORIES.filter((c) => {
    const env =
      SHOP_INTEGRATIONS.byCategory[c][0]?.integration.descriptor.env ?? []
    return env.length > 0 && !env.some((name) => name.endsWith('_URL'))
  })
  for (const [category, reason] of Object.entries(unavailable)) {
    assert.ok(mayReject.includes(category), category)
    assert.equal(reason, 'credentials-rejected')
  }
})

test(
  'the store config offers sign-in exactly when the config serves auth',
  onTheMock('commerce'),
  async () => {
    const { body } = await request(app.getHttpServer())
      .get('/bff/store-config')
      .expect(200)
    assert.equal(body.signIn, DEFAULTS.auth !== null)
  }
)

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

test(
  'sign-up, confirmation and sign-in run on the mock, end to end',
  onTheMock('commerce', 'auth'),
  async () => {
    const { shopper, email, signIn } = await shopperWithAccount()
    await signIn()

    const me = await shopper.get('/bff/customer/me')
    assert.equal(me.status, 200)
    assert.equal(me.body.email, email)
    assert.match(me.body.id, /^mock-customer-/)
  }
)

test(
  "the guest's cart survives sign-in",
  onTheMock('commerce', 'auth'),
  async () => {
    const { shopper, csrf, signIn } = await shopperWithAccount()
    const added = await shopper.post('/bff/cart/items', csrf, {
      productId: 'boot-product',
      variantId: '1',
      quantity: 2,
    })
    assert.equal(added.status, 201)

    await signIn()

    const cart = await shopper.get('/bff/cart')
    assert.equal(cart.status, 200)
    assert.deepEqual(
      cart.body.lineItems.map(({ productId, quantity }) => [
        productId,
        quantity,
      ]),
      [['boot-product', 2]]
    )
  }
)

test('a first visit gets only the CSRF cookie: no session cookie, no provider token', async () => {
  const shopper = browser()
  assert.equal((await shopper.get('/bff/csrf/token')).status, 200)

  assert.deepEqual(
    shopper.received.map((c) => c.split('=')[0]),
    ['csrf_token']
  )
  assert.match(shopper.received[0], /; HttpOnly/)
})

test(
  'after sign-in the browser gets one HttpOnly session cookie, and never a provider token',
  onTheMock('commerce', 'auth'),
  async () => {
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
      ['cart-version', 'csrf_token', 'session']
    )
    assert.ok(names.some((n) => n.startsWith('cart-')))
    const session = set.filter((c) => c.startsWith('session=')).at(-1)
    assert.match(session, /; HttpOnly/)
    assert.match(session, /; SameSite=Strict/)
    const value = session.split(';')[0].slice('session='.length)
    assert.match(
      value,
      new RegExp(`^\\d+_${DEFAULTS.auth}\\.[\\w-]+(\\.[\\w-]*)+$`)
    )
    // `<access expiry>_<auth id>.<JWE>`: no part of it reads as the session's content
    for (const part of value.split('.')) {
      assert.doesNotMatch(
        Buffer.from(part, 'base64url').toString(),
        /accessToken|refreshToken|vault/
      )
    }
  }
)

test('sign-out ends the session', onTheMock('commerce', 'auth'), async () => {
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

const onTheCommerceSearch = DEFAULTS.search
  ? {
      skip: `a search integration serves search (configured: ${DEFAULTS.search})`,
    }
  : onTheMock('commerce')

/** The products the shop's search answers `query` with in `language`. */
async function search(query, language = 'en-US') {
  const response = await request(app.getHttpServer())
    .get('/bff/productSearch')
    .set('Accept-Language', language)
    .query({ query })
    .expect(200)
  return response.body
}
const slugsOf = ({ products }) => products.map(({ slug }) => slug)

test(
  'search falls back to the mock commerce product search',
  onTheCommerceSearch,
  async () => {
    assert.ok((await search('shirt')).total > 0)
  }
)

// The mock's search catalogue: products with search keywords per language (integrations/mock/commerce)
const PANTS = ['e2e-slim-fit-pants', 'e2e-cargo-pants']
const SEARCH_KEYWORDS = {
  'en-US': { name: 'pants', keyword: 'trousers', otherLanguage: 'beinkleid' },
  'de-DE': { name: 'hose', keyword: 'beinkleid', otherLanguage: 'trousers' },
}

for (const [language, words] of Object.entries(SEARCH_KEYWORDS)) {
  test(
    `in ${language} a search keyword finds the products its name finds, in the same order`,
    onTheCommerceSearch,
    async () => {
      const byName = await search(words.name, language)
      const byKeyword = await search(words.keyword, language)
      assert.deepEqual(slugsOf(byName), PANTS)
      assert.deepEqual(byKeyword.products, byName.products)
      assert.equal(byKeyword.total, byName.total)
    }
  )

  test(
    `in ${language} a keyword of another language and a word in no name or keyword find none of them`,
    onTheCommerceSearch,
    async () => {
      for (const query of [words.otherLanguage, 'jeans']) {
        const found = slugsOf(await search(query, language))
        assert.deepEqual(
          found.filter((slug) => PANTS.includes(slug)),
          [],
          query
        )
      }
    }
  )
}
