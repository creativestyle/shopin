// A body the BFF's parser refuses answers the parser's status, not 500: a queue then does not send it again
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const { cases: CASES, server } = await nestApp(['commerce', 'psp'], {
  errorFilter: true,
})

const notify = () =>
  request(server())
    .post('/bff/payment/notify')
    .set('Content-Type', 'application/json')

test('a JSON body over the 100 KB limit is answered 413', CASES, async () => {
  const { body } = await notify()
    .send(
      JSON.stringify({ paymentId: 'pay-1', padding: 'x'.repeat(150 * 1024) })
    )
    .expect(413)
  assert.deepEqual(body, { statusCode: 413, message: 'Payload Too Large' })
})

test('a body that is no JSON is answered 400', CASES, async () => {
  const { body } = await notify().send('{"paymentId":').expect(400)
  assert.deepEqual(body, { statusCode: 400, message: 'Bad request' })
})
