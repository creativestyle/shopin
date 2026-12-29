// The email port as a BFF feature uses it, on the built BFF and the mock email: capabilities name the integration, and
// what is sent through the request's services is what the mock kept. Skipped where setup installed no mock email.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { ContextIdFactory, NestFactory } from '@nestjs/core'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const require = createRequire(import.meta.url)
const { cases: CASES, server } = await nestApp(['commerce', 'email'])
// Not loaded when the cases cannot run. The mock comes from the wiring's own folder: the instance the BFF loaded
const { DataSourceFactory } = CASES.skip
  ? {}
  : await import('../dist/data-source/data-source.factory.js')
const mock = CASES.skip
  ? {}
  : createRequire(require.resolve('@config/shop'))('@integrations/mock-email')
// No route sends mail: the port comes from a second start of the same AppModule, without HTTP (nestApp gives a server)
const { AppModule } = CASES.skip ? {} : await import('../dist/app.module.js')
const app =
  AppModule &&
  (await NestFactory.createApplicationContext(AppModule, { logger: false }))
after(() => app?.close())

/** The email service of one request. */
async function emailService() {
  const requestId = ContextIdFactory.create()
  app.registerRequestByContextId({ headers: {} }, requestId)
  const factory = await app.resolve(DataSourceFactory, requestId)
  return factory.getServices().emailService
}

const message = {
  id: 'bff-1',
  to: 'ada@example.com',
  locale: 'de-DE',
  templateId: 'password-reset',
  data: { link: 'https://shop.example/reset' },
}

test('capabilities name the email integration', CASES, async () => {
  const { body } = await request(server()).get('/bff/capabilities')
  assert.equal(body.integrations.email, 'mock')
})

test('a message sent twice with one id is kept once', CASES, async () => {
  const email = await emailService()
  await email.sendMessage(message)
  await email.sendMessage(message)
  assert.deepEqual(mock.sentTo(message.to), [message])
})

test('an invalid recipient answers 400 and sends nothing', CASES, async () => {
  const refused = { ...message, id: 'bff-2', to: 'not-an-address' }
  const email = await emailService()
  await assert.rejects(email.sendMessage(refused), { status: 400 })
  assert.deepEqual(mock.sentTo(refused.to), [])
})

test('a list subscription reaches the mock', CASES, async () => {
  const subscription = { email: 'ada@example.com', list: 'newsletter' }
  const email = await emailService()
  await email.subscribeToList(subscription)
  assert.deepEqual(mock.subscriptionsOf(subscription.email), [subscription])
})
