// A shop that leaves out the optional categories cms, psp and auth (patched into the built wiring before it loads):
// their routes are not mounted, and capabilities report no integration for them.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
import request from 'supertest'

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

const LEFT_OUT = ['cms', 'psp', 'auth']
const wiring = createRequire(import.meta.url)('@config/shop')
for (const category of LEFT_OUT) {
  delete wiring.config[category]
}
for (let i = wiring.installed.length - 1; i >= 0; i--) {
  if (LEFT_OUT.includes(wiring.installed[i].integration.descriptor.category)) {
    wiring.installed.splice(i, 1)
  }
}
const { AppModule } = await import('../dist/app.module.js')

let app
before(async () => {
  app = await NestFactory.create(AppModule, { logger: false })
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

test('the routes of a left-out category answer 404', async () => {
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

test('capabilities report no integration for a left-out category', async () => {
  const { body } = await request(app.getHttpServer())
    .get('/bff/capabilities')
    .expect(200)
  assert.deepEqual(body.integrations, {
    commerce: 'mock',
    search: null,
    cms: null,
    psp: null,
    auth: null,
  })
})
