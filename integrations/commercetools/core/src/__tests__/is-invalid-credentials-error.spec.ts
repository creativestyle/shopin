import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isInvalidCredentialsError } from '..'

const ctError = (statusCode: number, code?: string) => ({
  statusCode,
  body: { errors: code ? [{ code }] : [] },
})

describe('isInvalidCredentialsError', () => {
  it('matches a 400 InvalidCredentials', () => {
    assert.equal(
      isInvalidCredentialsError(ctError(400, 'InvalidCredentials')),
      true
    )
  })

  for (const [name, error] of [
    ['another 400', ctError(400, 'InvalidOperation')],
    ['a bare 400', ctError(400)],
    [
      'InvalidCredentials on another status',
      ctError(401, 'InvalidCredentials'),
    ],
    [
      "the password grant's refusal",
      {
        statusCode: 400,
        body: { error: 'invalid_customer_account_credentials' },
      },
    ],
    ['a network error', new Error('ECONNRESET')],
    ['null', null],
    ['a string', 'InvalidCredentials'],
  ] as const) {
    it(`does not match ${name}`, () => {
      assert.equal(isInvalidCredentialsError(error), false)
    })
  }
})
