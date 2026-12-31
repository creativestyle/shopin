// Sign-in swapped for an outside identity provider: a stand-in defined here, wired in place of the mock's own
// sign-in before the built BFF loads. The mock commerce code is the same as on the shop config.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { Module } from '@nestjs/common'
import { ServiceUnavailableException } from '@nestjs/common'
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

const PEOPLE = {
  'ada@example.com': { subject: 'outside|ada', emailVerified: true },
  'eve@example.com': { subject: 'outside|eve', emailVerified: false },
  // an access token that expires a second after sign-in, so the next request refreshes it
  'kay@example.com': {
    subject: 'outside|kay',
    emailVerified: true,
    expiresIn: 1,
  },
}
const refreshes = []
const signOuts = []
const issued = []
const tokens = () => {
  const pair = {
    accessToken: randomBytes(600).toString('base64url'),
    refreshToken: randomBytes(48).toString('base64url'),
    expiresIn: 3600,
  }
  issued.push(pair.refreshToken)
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
          ...tokens(),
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
    resetPasswordService: {
      resetPassword: async ({ tokenValue: externalId }) => ({
        success: true,
        externalId,
      }),
    },
    refreshTokenService: {
      refreshToken: async ({ refreshToken }) => {
        refreshes.push(refreshToken)
        return tokens()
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
// The class the BFF loaded (the same CommonJS file), for a case to break its list of ended sessions
const { CustomerLinkService } = CASES.skip
  ? {}
  : createRequire(createRequire(import.meta.url).resolve('@config/shop'))(
      '@integrations/mock-commerce'
    )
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
    jar,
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

/** ada@example.com signed in on a new device, and her e-mail as the BFF answers it (none once signed out). */
async function ada() {
  const device = browser()
  await device.post('/bff/auth/login', {
    email: 'ada@example.com',
    password: 'Secret123!',
  })
  return device
}
const emailOn = async (device) => {
  const { status, body } = await device.get('/bff/customer/me')
  assert.equal(status, 200, 'signed in or a guest, not an error')
  return body?.email
}

test(
  'a copied cookie of the stand-in is refused after sign-out, also when the provider is down; another device stays',
  CASES,
  async () => {
    for (const down of [false, true]) {
      const [device, other] = [await ada(), await ada()]
      const copy = browser()
      device.jar.forEach((value, name) => copy.jar.set(name, value))
      assert.equal(await emailOn(copy), 'ada@example.com')

      if (down) {
        // the stand-in's sign-out calls this
        signOuts.push = () => {
          throw new Error('stand-in: down')
        }
      }
      const signedOut = await device.post('/bff/auth/logout', {})
      delete signOuts.push

      assert.ok(signedOut.status < 300)
      assert.equal(await emailOn(device), undefined)
      assert.equal(await emailOn(copy), undefined)
      assert.equal(await emailOn(other), 'ada@example.com')
    }
  }
)

test(
  "a sign-in with a signed-out session's cookies does not take that customer's wishlist along",
  CASES,
  async () => {
    const device = await ada()
    await device.post('/bff/wishlist/items', { productId: 'private-product' })
    const copy = browser()
    device.jar.forEach((value, name) => copy.jar.set(name, value))
    await device.post('/bff/auth/logout', {})
    // sign-in reads a wishlist to merge only with a guest's cookie, which whoever holds the copy can add
    const guest = browser()
    await guest.post('/bff/wishlist/items', { productId: 'guest-product' })
    const guestList = [...guest.jar].find(([n]) =>
      n.startsWith('wishlist-guest')
    )
    copy.jar.set(...guestList)

    const signedIn = await copy.post('/bff/auth/login', {
      email: 'kay@example.com',
      password: 'Secret123!',
    })
    assert.equal(signedIn.status, 200)

    const { body } = await copy.get('/bff/wishlist')
    const products = body.items.map((i) => i.product.id)
    assert.ok(!products.includes('private-product'), products.join())
  }
)

test(
  'a password reset at the stand-in ends every device, and the answer does not name the person',
  CASES,
  async () => {
    const device = await ada()
    const reset = await browser().post('/bff/auth/reset-password', {
      tokenValue: 'standin|outside|ada',
      newPassword: 'Changed123!',
    })
    assert.deepEqual(reset.body, { success: true })

    assert.equal(await emailOn(device), undefined)
    assert.equal(await emailOn(await ada()), 'ada@example.com')
  }
)

test(
  'a list of ended sessions that cannot be read fails the request and keeps the session',
  CASES,
  async (t) => {
    const device = await ada()
    const list = t.mock.method(
      CustomerLinkService.prototype,
      'isSessionEnded',
      async () => {
        throw new ServiceUnavailableException()
      }
    )
    assert.equal((await device.get('/bff/customer/me')).status, 503)
    list.mock.restore()

    assert.equal(await emailOn(device), 'ada@example.com')
  }
)
