import { CommercetoolsErrorMatcher, CommercetoolsLoginService } from '..'

const tokenClients: { accessToken: string | undefined }[] = []
jest.mock('@integrations/commercetools-core', () => ({
  ...jest.requireActual('@integrations/commercetools-core'),
  // The client for a token: me() is the customer the token belongs to
  createTokenClient: (args: { accessToken: string | undefined }) => {
    tokenClients.push(args)
    return {
      me: () => ({
        get: () => ({
          execute: async () => ({
            body: {
              id: 'ct-1',
              email: 'ada@example.com',
              isEmailVerified: true,
            },
          }),
        }),
      }),
    }
  },
}))

/** The login, with the server's customer query answering `results`. */
function loginService(results: unknown[]) {
  const queries: unknown[] = []
  const serverClientService = {
    getClient: () => ({
      customers: () => ({
        get: (args: unknown) => {
          queries.push(args)
          return { execute: async () => ({ body: { results } }) }
        },
      }),
    }),
  }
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
    serverClientService as never
  )
  return { service, queries }
}

describe('CommercetoolsLoginService', () => {
  beforeEach(() => {
    tokenClients.length = 0
  })

  it('quotes the e-mail in its customer query, so an address cannot change the predicate', async () => {
    const { service, queries } = loginService([
      { id: 'ct-1', email: 'a"b@example.com', isEmailVerified: true },
    ])

    await service.login({ email: 'a"b@example.com', password: 'secret123' })

    expect(queries).not.toHaveLength(0)
    for (const query of queries) {
      expect(query).toEqual({
        queryArgs: { where: 'email="a\\"b@example.com"', limit: 1 },
      })
    }
  })

  it('reads the signed-in customer with their new token, so a missed e-mail lookup is no failure', async () => {
    // e.g. the address typed in another case than it is stored
    const { service } = loginService([])

    const result = await service.login({
      email: 'Ada@Example.com',
      password: 'secret123',
    })

    expect(tokenClients).toEqual([
      expect.objectContaining({ accessToken: 'customer-token' }),
    ])
    expect(result).toMatchObject({
      success: true,
      identity: { subject: 'ct-1', email: 'ada@example.com' },
      handover: { customerId: 'ct-1' },
    })
  })
})
