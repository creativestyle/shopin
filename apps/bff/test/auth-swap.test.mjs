// Sign-in swapped for an outside identity provider: a stand-in defined here, wired in place of the mock's own
// sign-in before the built BFF loads. The mock commerce code is the same as on the shop config.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { Module, UnauthorizedException } from '@nestjs/common'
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
  MOCK_COMMERCE_TEST_HOOKS: 'true',
})

const PEOPLE = {
  'ada@example.com': { subject: 'outside|ada', emailVerified: true },
  'eve@example.com': { subject: 'outside|eve', emailVerified: false },
  // an access token that expires a second after sign-in, so the next request refreshes it
  'kay@example.com': {
    subject: 'outside|kay',
    emailVerified: true,
    expiresIn: 1,
  },
  'gil@example.com': { subject: 'outside|gil', emailVerified: true },
  'hal@example.com': { subject: 'outside|hal', emailVerified: true },
}
const refreshes = []
const signOuts = []
const issued = []
/** Whose each refresh token is, and the people whose sign-in the BFF ended: their refreshes are refused */
const subjects = new Map()
const signInsEnded = []
const ended = new Set()
const tokens = (subject) => {
  const pair = {
    accessToken: randomBytes(600).toString('base64url'),
    refreshToken: randomBytes(48).toString('base64url'),
    expiresIn: 3600,
  }
  issued.push(pair.refreshToken)
  subjects.set(pair.refreshToken, subject)
  return pair
}
const standInPort = {
  getAuthServices: () => ({
    loginService: {
      login: async ({ email, password }) => {
        const person = PEOPLE[email]
        assert.ok(
          person && password === 'Secret123!',
          'stand-in: wrong credentials'
        )
        const { expiresIn = 3600, ...identity } = person
        return {
          success: true,
          ...tokens(identity.subject),
          expiresIn,
          idToken: randomBytes(600).toString('base64url'),
          identity: {
            provider: 'standin',
            email,
            firstName: 'Ada',
            lastName: 'Lovelace',
            ...identity,
          },
          // a forged handover: only the platform's own sign-in may hand a customer over
          handover: { customerId: 'victim' },
        }
      },
    },
    logoutService: { logout: async (session) => signOuts.push(session) },
    refreshTokenService: {
      refreshToken: async ({ refreshToken }) => {
        refreshes.push(refreshToken)
        const subject = subjects.get(refreshToken)
        if (ended.has(subject)) {
          throw new UnauthorizedException('stand-in: sign-in ended')
        }
        return tokens(subject)
      },
    },
    endSignInService: {
      endSignIn: async (session) => {
        signInsEnded.push(session)
        ended.add(subjects.get(session.refreshToken))
      },
    },
  }),
}
class StandInAuthModule {}
Module({
  providers: [{ provide: 'STANDIN_AUTH', useValue: standInPort }],
  exports: ['STANDIN_AUTH'],
})(StandInAuthModule)

// The mock's commerce, cms and psp, with the stand-in as the auth integration (requires no commerce: not a platform
// sign-in)
const wiring = createRequire(import.meta.url)('@config/shop')
const CASES = onlyTheMock(wiring, ['commerce', 'cms', 'psp'])
if (!CASES.skip) {
  wiring.config.auth = 'standin'
  wiring.installed.push({
    id: 'standin',
    integration: {
      descriptor: {
        category: 'auth',
        name: 'Stand-in',
        description: 'test',
        env: [],
        options: {},
      },
      module: StandInAuthModule,
      port: 'STANDIN_AUTH',
    },
  })
}
// Not built at all when a case cannot run: nothing starts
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
  const cookies = () => [...jar].map(([n, v]) => `${n}=${v}`).join('; ')
  const send = (method, path, csrf, body) =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', cookies())
      .set('X-CSRF-Token', csrf ?? '')
      .send(body)
      .then(keep)
  return {
    get: (path) => send('get', path),
    post: async (path, body) =>
      send(
        'post',
        path,
        (await send('get', '/bff/csrf/token')).body.token,
        body
      ),
  }
}

test(
  "the guest's cart survives sign-in with the stand-in; the customer is the mock commerce's, never a handed-over one",
  CASES,
  async () => {
    const shopper = browser()
    assert.equal(
      (
        await shopper.post('/bff/cart/items', {
          productId: 'swap-product',
          quantity: 3,
        })
      ).status,
      201
    )

    assert.equal(
      (
        await shopper.post('/bff/auth/login', {
          email: 'ada@example.com',
          password: 'Secret123!',
        })
      ).status,
      200
    )
    const session = issued.at(-1)

    const me = await shopper.get('/bff/customer/me')
    assert.equal(me.body.email, 'ada@example.com')
    assert.match(me.body.id, /^mock-customer-/)
    const cart = await shopper.get('/bff/cart')
    assert.deepEqual(
      cart.body.lineItems.map((i) => [i.productId, i.quantity]),
      [['swap-product', 3]]
    )

    // signing in again (another browser) finds the same customer by the external id
    const again = browser()
    await again.post('/bff/auth/login', {
      email: 'ada@example.com',
      password: 'Secret123!',
    })
    assert.equal((await again.get('/bff/customer/me')).body.id, me.body.id)

    // sign-out ends it, through the stand-in
    await shopper.post('/bff/auth/logout', {})
    assert.deepEqual(
      signOuts.map((s) => s.refreshToken),
      [session]
    )
    const signedOut = await shopper.get('/bff/customer/me')
    assert.equal(signedOut.status, 200, 'a guest, not an error')
    assert.equal(signedOut.body.email, undefined)
  }
)

test('an unverified email from the stand-in is refused', CASES, async () => {
  const response = await browser().post('/bff/auth/login', {
    email: 'eve@example.com',
    password: 'Secret123!',
  })
  assert.equal(response.status, 403)
})

/** How many `Set-Cookie: session=` headers a response carries: a browser keeps only the last. */
const sessionCookies = (response) =>
  (response.headers['set-cookie'] ?? []).filter((c) => c.startsWith('session='))
    .length

test(
  "the stand-in's refresh over HTTP keeps the same customer",
  CASES,
  async () => {
    const shopper = browser()
    const login = await shopper.post('/bff/auth/login', {
      email: 'kay@example.com',
      password: 'Secret123!',
    })
    assert.equal(sessionCookies(login), 1, 'sign-in sends one session cookie')
    const signedIn = (await shopper.get('/bff/customer/me')).body.id
    assert.match(signedIn, /^mock-customer-/)

    // past the one-second access token: the next request refreshes through the stand-in
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const after = await shopper.get('/bff/customer/me')

    assert.equal(refreshes.length, 1)
    assert.equal(sessionCookies(after), 1, 'a refresh sends one session cookie')
    assert.equal(after.body.id, signedIn)
    assert.equal(after.body.email, 'kay@example.com')
  }
)

test(
  "a wishlist call past the access token refreshes it and returns the signed-in shopper's own wishlist",
  CASES,
  async () => {
    const shopper = browser()
    await shopper.post('/bff/auth/login', {
      email: 'kay@example.com',
      password: 'Secret123!',
    })
    const refreshed = refreshes.length

    // past the one-second access token: the add itself refreshes it (its session cookie shows it was not the CSRF fetch)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const added = await shopper.post('/bff/wishlist/items', {
      productId: 'kept-product',
    })

    assert.equal(added.status, 201)
    assert.equal(refreshes.length, refreshed + 1)
    assert.equal(sessionCookies(added), 1, 'a refresh sends one session cookie')
    assert.ok(
      !added.headers['set-cookie'].some((c) => c.startsWith('wishlist-')),
      'the add uses the wishlist from sign-in, not a new one'
    )

    const wishlist = await shopper.get('/bff/wishlist')
    assert.equal(wishlist.status, 200)
    assert.equal(wishlist.body.id, added.body.id)
    assert.deepEqual(
      wishlist.body.items.map((i) => i.product.id),
      ['kept-product']
    )
    assert.equal(
      (await shopper.get('/bff/customer/me')).body.email,
      'kay@example.com',
      'still signed in'
    )
  }
)

/** The signed-out answer: a 401 with the code, the session cookie cleared. */
function assertSignedOut(response) {
  assert.equal(response.status, 401, JSON.stringify(response.body))
  assert.equal(response.body.code, 'SIGNED_OUT')
  assert.ok(
    (response.headers['set-cookie'] ?? []).some((c) =>
      c.startsWith('session=;')
    ),
    'the session cookie is cleared'
  )
}

/** The back office's hooks: the customer deleted, or blocked */
const REMOVE = {
  deleted: (id) =>
    request(app.getHttpServer()).delete(`/bff/mock-commerce/customers/${id}`),
  blocked: (id) =>
    request(app.getHttpServer()).post(
      `/bff/mock-commerce/customers/${id}/block`
    ),
}

for (const [how, email] of [
  ['deleted', 'gil@example.com'],
  ['blocked', 'hal@example.com'],
]) {
  test(
    `a linked customer the back office ${how} is signed out on every browser at its next request, the stand-in asked once`,
    CASES,
    async () => {
      const here = browser()
      const elsewhere = browser()
      for (const shopper of [here, elsewhere]) {
        await shopper.post('/bff/auth/login', { email, password: 'Secret123!' })
      }
      const { id } = (await here.get('/bff/customer/me')).body
      assert.match(id, /^mock-customer-/)
      const asked = signInsEnded.length

      assert.equal((await REMOVE[how](id)).status, 204)

      for (const shopper of [here, elsewhere]) {
        assertSignedOut(await shopper.get('/bff/customer/me'))
      }
      // the second browser's refresh check was refused: its sign-in had ended with the first one's
      assert.equal(signInsEnded.length - asked, 1)
      for (const shopper of [here, elsewhere]) {
        const me = await shopper.get('/bff/customer/me')
        assert.equal(me.status, 200, 'a guest, not an error')
        assert.equal(me.body.email, undefined)
      }
    }
  )
}
