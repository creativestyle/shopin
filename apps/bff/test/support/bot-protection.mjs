// What the bot protection tests share: the protected routes and a shopper who sends a challenge token.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { browser } from './browser.mjs'

const person = () => ({
  email: `${randomUUID()}@example.com`,
  password: 'Secret-123',
  firstName: 'Ada',
  lastName: 'Lovelace',
  acceptTerms: true,
})

export function botProtectedShopper(server) {
  /** Posts to /bff/auth/<path> as a new browser, with the token when there is one. */
  const post = async (path, body, token) => {
    const headers = token ? { 'X-Bot-Protection-Token': token } : {}
    const { send } = browser(server, new Map(), headers)
    const response = await send('post', `/bff/auth/${path}`, body)
    return { status: response.status, body: response.body }
  }
  return {
    post,
    /** An account that can sign in: its e-mail and password. */
    async account() {
      const { email, password, ...rest } = person()
      const signedUp = await post('register', { email, password, ...rest })
      assert.equal(signedUp.body.success, true, JSON.stringify(signedUp))
      const tokenValue = signedUp.body.emailToken
      const confirmed = await post('confirm-email', { tokenValue })
      assert.equal(confirmed.status, 200)
      return { email, password }
    },
    /** Path, action and a valid body of each route that always asks */
    ROUTES: [
      ['register', 'register', person()],
      ['forgot-password', 'forgot_password', { email: 'a@example.com' }],
      [
        'resend-verification-email',
        'resend_verification_email',
        { email: 'a@example.com' },
      ],
    ],
  }
}
