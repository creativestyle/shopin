// A platform that rejects its credentials at start, on the built BFF: the mock's cms and auth get a start-up check
// that answers "rejected" (patched into the wiring before it loads). Their categories
// answer 503 naming only the category, capabilities report them, sign-out still works and commerce still serves.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { Module } from '@nestjs/common'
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

/** The mock's package for a category, with this start-up check beside its own port. */
function standIn(category, check) {
  const index = wiring.installed.findIndex(
    ({ integration }) => integration.descriptor.category === category
  )
  const { integration } = wiring.installed[index]
  class Check {}
  class StandIn {}
  Module({
    imports: [integration.module],
    providers: [{ provide: Check, useValue: { check } }],
    exports: [integration.module, Check],
  })(StandIn)
  wiring.installed[index] = {
    id: 'mock',
    integration: { ...integration, module: StandIn, credentialsCheck: Check },
  }
}
// how often the cms check ran: in all, and by the time the BFF had started
let cmsChecks = 0
let checksAtInit
if (!CASES.skip) {
  standIn('cms', async () => {
    cmsChecks++
    return false
  })
  standIn('auth', async () => false)
  // a check that throws is no answer: it neither stops the start nor marks psp unavailable
  standIn('psp', async () => {
    throw new Error('the check itself failed')
  })
}
// A shop's own category: the BFF hands out its raw port (no 503), so its check must not run at start
let ownChecks = 0
if (!CASES.skip) {
  class Check {}
  class Reviews {}
  Module({
    providers: [
      {
        provide: Check,
        useValue: {
          check: async () => {
            ownChecks++
            return false
          },
        },
      },
      { provide: 'acme-reviews', useValue: {} },
    ],
    exports: [Check, 'acme-reviews'],
  })(Reviews)
  Object.assign(wiring.config, { categories: ['reviews'], reviews: 'acme' })
  wiring.installed.push({
    id: 'acme',
    integration: {
      descriptor: {
        category: 'reviews',
        name: 'acme',
        description: 'acme',
        env: [],
        options: {},
      },
      module: Reviews,
      port: 'acme-reviews',
      credentialsCheck: Check,
    },
  })
}
// Not built at all when a case cannot run: nothing starts
const { AppModule } = CASES.skip ? {} : await import('../dist/app.module.js')
const { HttpErrorFilter } =
  await import('../dist/common/filters/http-exception.filter.js')

let app
before(async () => {
  if (CASES.skip) {
    return
  }
  app = await NestFactory.create(AppModule, { logger: false })
  // as main.ts: the body a client gets
  app.useGlobalFilters(new HttpErrorFilter())
  app.use(cookieParser())
  app.setGlobalPrefix('bff')
  await app.init()
  checksAtInit = cmsChecks
})
after(() => app?.close())

/** A browser's cookie jar: the BFF's cookies are Secure, which supertest's agent does not send over http. */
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
  const server = () => app.getHttpServer()
  return {
    jar,
    get: (path) =>
      request(server()).get(path).set('Cookie', cookies()).then(keep),
    post: (path, csrf, body) =>
      request(server())
        .post(path)
        .set('Cookie', cookies())
        .set('X-CSRF-Token', csrf)
        .send(body)
        .then(keep),
  }
}

const UNAVAILABLE_BODY = (category) => ({
  statusCode: 503,
  message: 'Service unavailable',
  code: `${category}-unavailable`,
})

test(
  'capabilities report each rejected category with the fixed reason',
  CASES,
  async () => {
    const response = await request(app.getHttpServer())
      .get('/bff/capabilities')
      .expect(200)
    assert.deepEqual(response.body.unavailable, {
      cms: 'credentials-rejected',
      auth: 'credentials-rejected',
    })
  }
)

test(
  'a request to a rejected category answers 503 naming only the category',
  CASES,
  async () => {
    const response = await request(app.getHttpServer()).get(
      '/bff/content/header'
    )
    assert.equal(response.status, 503)
    assert.deepEqual(response.body, UNAVAILABLE_BODY('cms'))
  }
)

test(
  'sign-in on a rejected auth answers 503 naming only auth',
  CASES,
  async () => {
    const shopper = browser()
    const { token } = (await shopper.get('/bff/csrf/token')).body
    const response = await shopper.post('/bff/auth/login', token, {
      email: 'shopper@example.com',
      password: 'Secret123!',
    })
    assert.equal(response.status, 503)
    assert.deepEqual(response.body, UNAVAILABLE_BODY('auth'))
  }
)

// A platform's own sign-in also hands out the guest sessions, so a shopper here has at most a session from before
test('sign-out still works and clears the session cookie', CASES, async () => {
  const shopper = browser()
  const { token } = (await shopper.get('/bff/csrf/token')).body
  const signedOut = await request(app.getHttpServer())
    .post('/bff/auth/logout')
    .set(
      'Cookie',
      `csrf_token=${shopper.jar.get('csrf_token')}; session=from-before`
    )
    .set('X-CSRF-Token', token)
    .send({})
  assert.equal(signedOut.status, 200, JSON.stringify(signedOut.body))
  assert.deepEqual(signedOut.body, { success: true })
  const cleared = signedOut.headers['set-cookie'].find((cookie) =>
    cookie.startsWith('session=;')
  )
  assert.match(cleared ?? '', /Expires=Thu, 01 Jan 1970/)
})

test(
  'a category whose platform accepted the credentials still serves',
  CASES,
  async () => {
    const response = await request(app.getHttpServer()).get('/bff/store-config')
    assert.equal(response.status, 200)
  }
)

test(
  "a shop's own category is not checked at start: only SHOPin's categories can answer 503",
  CASES,
  () => assert.equal(ownChecks, 0)
)

test(
  'the check runs once, while the BFF starts, and not on requests',
  CASES,
  async () => {
    assert.equal(checksAtInit, 1)
    await request(app.getHttpServer()).get('/bff/capabilities').expect(200)
    await request(app.getHttpServer()).get('/bff/content/header')
    assert.equal(cmsChecks, 1)
  }
)
