// A demo deployed without a vendor's variables, on the built BFF: a stand-in vendor commerce (its variable unset, its
// module failing if it is ever built) is listed first, before the mock, in a demo config patched into the wiring.
// The BFF starts without it, and the mock serves commerce.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { Module } from '@nestjs/common'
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
delete process.env.VENDOR_KEY

class VendorModule {}
Module({
  providers: [
    {
      provide: 'VENDOR_COMMERCE',
      useFactory: () => {
        throw new Error('the left-out vendor was built')
      },
    },
  ],
  exports: ['VENDOR_COMMERCE'],
})(VendorModule)

const wiring = createRequire(import.meta.url)('@config/shop')
const CASES = onlyTheMock(wiring, ['commerce'])
if (!CASES.skip) {
  Object.assign(wiring.config, { demo: true, commerce: ['vendor', 'mock'] })
  wiring.installed.push({
    id: 'vendor',
    integration: {
      descriptor: {
        category: 'commerce',
        name: 'Vendor',
        description: 'test',
        env: ['VENDOR_KEY'],
        options: {},
      },
      module: VendorModule,
      port: 'VENDOR_COMMERCE',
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
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

test(
  'the mock serves commerce in place of the vendor left out',
  CASES,
  async () => {
    const capabilities = await request(app.getHttpServer())
      .get('/bff/capabilities')
      .expect(200)
    assert.equal(capabilities.body.demo, true)
    assert.equal(capabilities.body.integrations.commerce, 'mock')
    assert.deepEqual(capabilities.body.unavailable, {})
    await request(app.getHttpServer()).get('/bff/store-config').expect(200)
  }
)
