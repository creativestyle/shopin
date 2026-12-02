import { ForbiddenException } from '@nestjs/common'
import { CommercetoolsErrorMatcher, CommercetoolsLoginService } from '..'

/** What the token clients did: whose token, and the guest cart merges (me().login() with the guest's token). */
const calls = { tokens: [] as (string | undefined)[], merges: 0 }
let customer = { id: 'ct-1', email: 'ada@example.com', isEmailVerified: true }

jest.mock('@integrations/commercetools-core', () => ({
  ...jest.requireActual('@integrations/commercetools-core'),
  // The client for a token: me() is the customer the token belongs to
  createTokenClient: ({ accessToken }: { accessToken: string | undefined }) => {
    calls.tokens.push(accessToken)
    return {
      me: () => ({
        get: () => ({ execute: async () => ({ body: customer }) }),
        login: () => ({
          post: () => ({
            execute: async () => {
              calls.merges += 1
              return { body: {} }
            },
          }),
        }),
      }),
    }
  },
}))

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
    customer = { id: 'ct-1', email: 'ada@example.com', isEmailVerified: true }
  })

  it('reads the signed-in customer with their new token, makes no e-mail lookup of its own, then takes the guest cart over', async () => {
    const { service } = loginService()

    const result = await service.login({
      email: 'Ada@Example.com',
      password: 'secret123',
    })

    expect(calls.tokens).toEqual(['customer-token', 'guest-token'])
    expect(calls.merges).toBe(1)
    expect(result).toMatchObject({
      success: true,
      identity: { subject: 'ct-1', email: 'ada@example.com' },
      handover: { customerId: 'ct-1' },
    })
  })

  it('refuses an unverified e-mail whatever its letter case, before the guest cart is taken over', async () => {
    customer = { ...customer, isEmailVerified: false }
    const { service } = loginService()

    await expect(
      service.login({ email: 'ADA@example.com', password: 'secret123' })
    ).rejects.toBeInstanceOf(ForbiddenException)
    expect(calls.merges).toBe(0)
  })
})
