/**
 * The recorder's guard (recording-guard.mjs): a recording holds no credential, no real host of the project, no real
 * e-mail address and no token. The recording is local only (git-ignored); the guard keeps a shared copy safe too.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { recordingProblems } from './recording-guard.mjs'

const clean = JSON.stringify({
  cases: {
    'a case': {
      outcome: 'passed',
      responses: {
        'POST https://auth.recorded.invalid/oauth/token': [
          { status: 200, body: { access_token: 'recorded-access_token' } },
        ],
        'GET https://api.recorded.invalid/recorded-project/me/carts': [
          {
            status: 200,
            body: {
              email: 'contract@example.com',
              image: 'https://images.eu-central-1.aws.commercetools.com/x.png',
            },
          },
        ],
      },
    },
  },
})

describe('commercetools contract recording: safe to commit', () => {
  it('a recording with only recorded stand-ins passes', () => {
    assert.deepEqual(recordingProblems(clean), [])
  })

  for (const [what, text, secrets, expected] of [
    [
      'a real token',
      clean.replace('recorded-access_token', 'eNq9realtoken'),
      [],
      /real "access_token"/,
    ],
    [
      'a JSON web token',
      clean.replace(
        'recorded-access_token',
        'recorded-x eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl'
      ),
      [],
      /JSON web token/,
    ],
    [
      'a bearer token',
      clean.replace('"outcome"', '"Bearer abcdefghij123", "outcome"'),
      [],
      /bearer token/,
    ],
    [
      'a real e-mail address',
      clean.replace('contract@example.com', 'anna.nowak@gmail.com'),
      [],
      /anna\.nowak@gmail\.com/,
    ],
    [
      'the project API host',
      clean.replace(
        'api.recorded.invalid',
        'api.europe-west1.gcp.commercetools.com'
      ),
      [],
      /names the host/,
    ],
    [
      'a client secret field',
      clean.replace('"outcome"', '"client_secret": "x", "outcome"'),
      [],
      /"client_secret"/,
    ],
    [
      'a value from .env',
      clean.replace('recorded-project', 'my-shop-prod'),
      ['my-shop-prod'],
      /value from \.env/,
    ],
  ]) {
    it(`refuses ${what}`, () => {
      const problems = recordingProblems(text, secrets)
      assert.ok(
        problems.some((p) => expected.test(p)),
        problems.join('; ')
      )
    })
  }
})
