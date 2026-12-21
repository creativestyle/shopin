import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { ForbiddenException } from '@nestjs/common'
import { CommercetoolsErrorMatcher, CommercetoolsLoginService } from '..'

/** What the token clients did: whose token, and the guest cart merges (me().login() with the guest's token). */
const calls = {
  tokens: [] as (string | undefined)[],
  merges: 0,
  signInModes: [] as unknown[],
}
let customer = { id: 'ct-1', email: 'ada@example.com', isEmailVerified: true }

/**
 * The package's index re-exports createTokenClient as a non-configurable getter; that getter reads the export of the
 * module that defines it on every call, so the replacement goes there.
 */
const tokenClientModule: {
  createTokenClient: (options: { accessToken: string | undefined }) => unknown
} = createRequire(__filename)(
  join(
    dirname(require.resolve('@integrations/commercetools-core')),
    'token-client.js'
  )
)
// The client for a token: me() is the customer the token belongs to
mock.method(
  tokenClientModule,
  'createTokenClient',
  ({ accessToken }: { accessToken: string | undefined }) => {
    calls.tokens.push(accessToken)
    return {
      me: () => ({
        get: () => ({ execute: async () => ({ body: customer }) }),
        login: () => ({
          post: ({ body }: { body: { activeCartSignInMode?: unknown } }) => ({
            execute: async () => {
              calls.merges += 1
              calls.signInModes.push(body.activeCartSignInMode)
              return { body: {} }
            },
          }),
        }),
      }),
    }
  }
)

/** The login, with a guest session (its anonymous token). It has no server client: no customer lookup of its own. */
function loginService() {
  const oauthTokenService = {
    getProjectKey: () => 'shop',
    requestToken: async () => ({
      accessToken: 'customer-token',
      refreshToken: 'r',
      expiresIn: 60,
    }),
  }
  const service = new CommercetoolsLoginService(
    oauthTokenService as never,
    new CommercetoolsErrorMatcher(),
    { getOrThrow: () => 'https://api.example' } as never,
    { getAccessToken: async () => 'guest-token' } as never
  )
  return { service }
}

describe('CommercetoolsLoginService', () => {
  beforeEach(() => {
    calls.tokens = []
    calls.merges = 0
    calls.signInModes = []
    customer = { id: 'ct-1', email: 'ada@example.com', isEmailVerified: true }
  })

  it('reads the signed-in customer with their new token, makes no e-mail lookup of its own, then takes the guest cart over', async () => {
    const { service } = loginService()

    const result = await service.login({
      email: 'Ada@Example.com',
      password: 'secret123',
    })

    assert.deepEqual(calls.tokens, ['customer-token', 'guest-token'])
    assert.equal(calls.merges, 1)
    // the project's rule, named rather than left to the platform's default
    assert.deepEqual(calls.signInModes, ['MergeWithExistingCustomerCart'])
    assert.partialDeepStrictEqual(result, {
      success: true,
      identity: { subject: 'ct-1', email: 'ada@example.com' },
      handover: { customerId: 'ct-1' },
    })
  })

  it('refuses an unverified e-mail whatever its letter case, before the guest cart is taken over', async () => {
    customer = { ...customer, isEmailVerified: false }
    const { service } = loginService()

    await assert.rejects(
      service.login({ email: 'ADA@example.com', password: 'secret123' }),
      ForbiddenException
    )
    assert.equal(calls.merges, 0)
  })
})
