// A shop without the bot protection category: no protected route asks for a challenge, whatever token is sent.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nestApp } from './support/nest-app.mjs'
import { botProtectedShopper } from './support/bot-protection.mjs'

const { cases: CASES, server } = await nestApp(['commerce', 'auth'], {
  errorFilter: true,
})
const { post, account, ROUTES } = botProtectedShopper(server)

test(
  'sign-up, forgot-password and resend-verification run',
  CASES,
  async () => {
    for (const [path, , body] of ROUTES) {
      const { status, body: answer } = await post(path, body, 'forged')
      assert.deepEqual([path, status, answer.success], [path, 200, true])
    }
  }
)

test('sign-in runs after any number of wrong passwords', CASES, async () => {
  const known = await account()
  for (let i = 0; i < 7; i++) {
    const wrong = { ...known, password: 'wrong-password' }
    assert.equal((await post('login', wrong, 'forged')).body.reason, undefined)
  }
  const { status, body } = await post('login', known, 'forged')
  assert.deepEqual([status, body.success], [200, true])
})
