// The demo's per-visitor switch on the built BFF: the wiring is patched into a demo before it loads (a second mock
// commerce under another id, a stand-in outside sign-in, the demo's selection reader).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import request from 'supertest'
import { INTEGRATIONS_HEADER } from '@config/constants'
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

const standIn = {
  getAuthServices: () => ({
    loginService: {
      login: async ({ email }) => ({
        success: true,
        accessToken: randomBytes(32).toString('base64url'),
        refreshToken: randomBytes(32).toString('base64url'),
        expiresIn: 3600,
        identity: {
          provider: 'standin',
          subject: email,
          email,
          emailVerified: true,
        },
      }),
    },
  }),
}
class StandInAuthModule {}
Module({
  providers: [{ provide: 'STANDIN_AUTH', useValue: standIn }],
  exports: ['STANDIN_AUTH'],
})(StandInAuthModule)

const wiring = createRequire(import.meta.url)('@config/shop')
// The mock in every category it has, then a second mock commerce (its own package again) and the stand-in sign-in
const CASES = onlyTheMock(wiring, ['commerce', 'cms', 'psp', 'auth'])
if (!CASES.skip) {
  const mockCommerce = wiring.installed.find(
    ({ integration }) => integration.descriptor.category === 'commerce'
  )
  Object.assign(wiring.config, {
    demo: true,
    commerce: ['mock', 'mock-b'],
    auth: ['mock', 'standin'],
  })
  wiring.config.auth.push('unset')
  // a .env cannot set it: the demo starts without the integration that needs it
  delete process.env.STANDIN_UNSET_KEY
  wiring.installed.push(
    { id: 'mock-b', integration: mockCommerce.integration },
    {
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
    },
    {
      id: 'unset',
      integration: {
        descriptor: {
          category: 'auth',
          name: 'Unset',
          description: 'test',
          env: ['STANDIN_UNSET_KEY'],
          options: {},
        },
        module: StandInAuthModule,
        port: 'STANDIN_AUTH',
      },
    }
  )
}
// A stand-in for the demo's header reader (apps import no demo package), mirroring
// demo/data-source-header-reader/src/index.ts: change both together. Already the wiring's own with the demo on
wiring.readSelection ??= ({ headers }) => {
  const value = headers[INTEGRATIONS_HEADER.toLowerCase()]
  return typeof value === 'string' ? value : undefined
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

// commerce_search_cms_psp_auth_bot-protection
const DEFAULTS = 'mock_none_mock_mock_mock_none'
const OTHER = 'mock-b_none_mock_mock_standin_none'

/** A visitor's browser; every request carries the selection the proxy would send for its cookie. */
function visitor() {
  const jar = new Map()
  let selection = DEFAULTS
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
      .set('X-Integrations', selection)
      .set('X-CSRF-Token', csrf ?? '')
      .send(body)
      .then(keep)
  const post = async (path, body) =>
    send('post', path, (await send('get', '/bff/csrf/token')).body.token, body)
  return {
    switchTo: (value) => (selection = value),
    get: (path) => send('get', path),
    post,
    cart: async () =>
      ((await send('get', '/bff/cart')).body?.lineItems ?? []).map(
        (i) => i.productId
      ),
    me: async () => (await send('get', '/bff/customer/me')).body?.email,
    signUpAndIn: async (email) => {
      const password = 'Secret123!'
      const { body } = await post('/bff/auth/register', {
        firstName: 'Ada',
        lastName: 'Lovelace',
        email,
        password,
        acceptTerms: true,
      })
      await post('/bff/auth/confirm-email', { tokenValue: body.emailToken })
      assert.equal(
        (await post('/bff/auth/login', { email, password })).status,
        200
      )
    },
  }
}

test(
  "switching integrations and back returns the visitor's cart and session, at once",
  CASES,
  async () => {
    const shopper = visitor()
    const onDefaults = `defaults-${Date.now()}@example.com`
    const onOther = `other-${Date.now()}@example.com`

    // a guest cart on each commerce
    await shopper.post('/bff/cart/items', { productId: 'on-defaults' })
    shopper.switchTo(OTHER)
    assert.equal(
      (await shopper.get('/bff/capabilities')).body.integrations.commerce,
      'mock-b'
    )
    assert.deepEqual(
      await shopper.cart(),
      [],
      "the other commerce's cart, empty"
    )
    await shopper.post('/bff/cart/items', { productId: 'on-other' })
    shopper.switchTo(DEFAULTS)
    assert.deepEqual(await shopper.cart(), ['on-defaults'])

    // signed in on each side, with each side's sign-in
    await shopper.signUpAndIn(onDefaults)
    shopper.switchTo(OTHER)
    assert.equal(
      await shopper.me(),
      undefined,
      'not signed in with the other sign-in yet'
    )
    assert.equal(
      (await shopper.post('/bff/auth/login', { email: onOther, password: 'x' }))
        .status,
      200
    )
    assert.equal(await shopper.me(), onOther)

    shopper.switchTo(DEFAULTS)
    assert.equal(await shopper.me(), onDefaults)
    assert.deepEqual(await shopper.cart(), ['on-defaults'])
    shopper.switchTo(OTHER)
    assert.equal(await shopper.me(), onOther)
    assert.deepEqual(await shopper.cart(), ['on-other'])
  }
)

test('a selection that cannot work is the defaults', CASES, async () => {
  const shopper = visitor()
  // mock sign-in requires the mock commerce
  shopper.switchTo('mock-b_none_mock_mock_mock_none')
  const { body } = await shopper.get('/bff/capabilities')
  assert.deepEqual(
    [body.selection, body.integrations.commerce, body.integrations.auth],
    ['shop', 'mock', 'mock']
  )
})

test(
  'an integration whose variables are unset is left out, and a selection naming it is the defaults',
  CASES,
  async () => {
    const shopper = visitor()
    shopper.switchTo('mock_none_mock_mock_unset_none')
    const { body } = await shopper.get('/bff/capabilities')
    assert.deepEqual(body.leftOut, { auth: ['unset'] })
    assert.deepEqual([body.selection, body.integrations.auth], ['shop', 'mock'])
  }
)
