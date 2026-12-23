// A shop of the mock's commerce alone, leaving out cms, psp, auth and email (patched into the built wiring before it
// loads): their routes are not mounted, capabilities report no integration for them, and the store config offers no
// sign-in.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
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
// commerce on the mock; cms, psp, auth, email (and search) left out
const CASES = onlyTheMock(wiring, ['commerce'])
// Not built at all when a case cannot run: nothing starts
const { AppModule } = CASES.skip ? {} : await import('../dist/app.module.js')

let app
before(async () => {
  if (CASES.skip) {
    return
  }
  app = await NestFactory.create(AppModule, { logger: false })
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

test('the routes of a left-out category answer 404', CASES, async () => {
  const server = app.getHttpServer()
  for (const path of [
    '/bff/content/header',
    '/bff/content/page/home',
    '/bff/payment/methods',
  ]) {
    assert.equal((await request(server).get(path)).status, 404, path)
  }
  assert.equal(
    (await request(server).post('/bff/auth/login').send({})).status,
    404,
    '/bff/auth/login'
  )
  // the commerce routes stay
  assert.equal((await request(server).get('/bff/capabilities')).status, 200)
})

test(
  'capabilities report no integration for a left-out category',
  CASES,
  async () => {
    const { body } = await request(app.getHttpServer())
      .get('/bff/capabilities')
      .expect(200)
    assert.deepEqual(body.integrations, {
      commerce: 'mock',
      search: null,
      cms: null,
      psp: null,
      auth: null,
      email: null,
    })
  }
)

test('the store config offers no sign-in without auth', CASES, async () => {
  const { body } = await request(app.getHttpServer())
    .get('/bff/store-config')
    .expect(200)
  assert.equal(body.signIn, false)
})
