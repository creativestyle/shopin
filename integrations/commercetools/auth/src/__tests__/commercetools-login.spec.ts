import { CommercetoolsErrorMatcher, CommercetoolsLoginService } from '..'

describe('CommercetoolsLoginService', () => {
  it('quotes the e-mail in its customer query, so an address cannot change the predicate', async () => {
    const queries: unknown[] = []
    const customer = {
      id: 'ct-1',
      email: 'a"b@example.com',
      isEmailVerified: true,
    }
    const serverClientService = {
      getClient: () => ({
        customers: () => ({
          get: (args: unknown) => {
            queries.push(args)
            return { execute: async () => ({ body: { results: [customer] } }) }
          },
        }),
      }),
    }
    const oauthTokenService = {
      getProjectKey: () => 'shop',
      requestToken: async () => ({
        accessToken: 'a',
        refreshToken: 'r',
        expiresIn: 60,
      }),
    }
    const service = new CommercetoolsLoginService(
      oauthTokenService as never,
      new CommercetoolsErrorMatcher(),
      {} as never,
      serverClientService as never
    )

    await service.login({ email: 'a"b@example.com', password: 'secret123' })

    expect(queries).not.toHaveLength(0)
    for (const query of queries) {
      expect(query).toEqual({
        queryArgs: { where: 'email="a\\"b@example.com"', limit: 1 },
      })
    }
  })
})
