// Bot protection over HTTP, on the built BFF and the mock: each protected route refuses a token the port does not
// accept and runs with a good one; sign-in asks only after failed attempts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'
import { botProtectedShopper } from './support/bot-protection.mjs'

const require = createRequire(import.meta.url)
const { cases: CASES, server } = await nestApp(
  ['commerce', 'auth', 'bot-protection'],
  { errorFilter: true }
)
// From the wiring's own folder: the instance the BFF loaded
const { issueToken } = CASES.skip
  ? {}
  : createRequire(require.resolve('@config/shop'))(
      '@integrations/mock-bot-protection'
    )
const { post, account, ROUTES } = botProtectedShopper(server)

const REFUSED = {
  status: 400,
  body: {
    statusCode: 400,
    message: 'Bad request',
    reason: 'challengeRequired',
  },
}

for (const [path, action, body] of ROUTES) {
  test(
    `${path} refuses a forged, a wrong-action and a used token, and runs with a good one`,
    CASES,
    async () => {
      const wrong = action === 'register' ? 'login' : 'register'
      assert.deepEqual(await post(path, body, 'forged'), REFUSED)
      assert.deepEqual(await post(path, body, issueToken(wrong)), REFUSED)

      // For sign-up also: the refused tries made no account, or this would find one
      const token = issueToken(action)
      const passed = await post(path, body, token)
      assert.deepEqual([passed.status, passed.body.success], [200, true])
      assert.deepEqual(await post(path, body, token), REFUSED)
    }
  )
}

test(
  'forgot-password and resend-verification refuse alike for an address with an account and one without',
  CASES,
  async () => {
    const { email } = await account()
    for (const [path] of ROUTES.slice(1)) {
      for (const address of [email, 'nobody@example.com']) {
        assert.deepEqual(
          await post(path, { email: address }, 'forged'),
          REFUSED
        )
      }
    }
  }
)

test(
  'sign-in asks after 5 wrong passwords, alike for a known and an unknown address, and a success ends it',
  CASES,
  async () => {
    const known = await account()
    const guess = (email) =>
      post('login', { email, password: 'wrong-password' }, 'forged')
    const sixGuesses = async (email) => {
      const answers = []
      for (let i = 0; i < 6; i++) {
        answers.push(await guess(email))
      }
      return answers
    }
    const answers = await sixGuesses(known.email)
    assert.ok(answers.slice(0, 5).every(({ body }) => !body.reason))
    assert.deepEqual(answers[5], REFUSED)
    assert.deepEqual(await sixGuesses('stranger@example.com'), answers)

    // The right password needs the challenge too
    assert.deepEqual(await post('login', known, 'forged'), REFUSED)
    const signedIn = await post('login', known, issueToken('login'))
    assert.deepEqual([signedIn.status, signedIn.body.success], [200, true])
    assert.equal((await guess(known.email)).body.reason, undefined)
  }
)

test('of 8 guesses at once, 5 reach the password check', CASES, async () => {
  const guess = { email: 'parallel@example.com', password: 'wrong-password' }
  const answers = await Promise.all(
    Array.from({ length: 8 }, () => post('login', guess, 'forged'))
  )
  const refused = answers.filter(({ body }) => body.reason).length
  assert.equal(refused, 3)
})

test(
  'a request without a CSRF token is refused first and does not use up its challenge',
  CASES,
  async () => {
    const [path, action, body] = ROUTES[1]
    const token = issueToken(action)
    const response = await request(server())
      .post(`/bff/auth/${path}`)
      .set('X-Bot-Protection-Token', token)
      .send(body)
    assert.equal(response.status, 403)
    assert.equal((await post(path, body, token)).status, 200)
  }
)
