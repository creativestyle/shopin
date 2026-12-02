import { CommercetoolsScopeCheck, missingScopes } from '../scope-check'

const config = {
  getOrThrow: (name: string) =>
    ({
      COMMERCETOOLS_PROJECT_KEY: 'shop',
      COMMERCETOOLS_CLIENT_ID: 'id',
      COMMERCETOOLS_CLIENT_SECRET: 'secret',
      COMMERCETOOLS_AUTH_URL: 'https://auth.example',
    })[name],
}

describe('commercetools start-up scope check', () => {
  it('names the scopes the API client lacks, and none with manage_project', () => {
    expect(
      missingScopes('manage_orders:shop view_published_products:shop', 'shop')
    ).toEqual(['manage_customers', 'manage_shopping_lists', 'manage_payments'])
    expect(missingScopes('manage_project:shop', 'shop')).toEqual([])
    // a scope of another project does not count
    expect(missingScopes('manage_project:other', 'shop')).toHaveLength(4)
  })

  it("asks for the client's token at start and names what is missing", async () => {
    const fetchToken = jest.fn(async () => ({
      json: async () => ({ scope: 'manage_customers:shop manage_orders:shop' }),
    }))

    const missing = await new CommercetoolsScopeCheck(
      config as never
    ).onModuleInit(fetchToken as never)

    expect(missing).toEqual(['manage_shopping_lists', 'manage_payments'])
    expect(fetchToken).toHaveBeenCalledWith(
      'https://auth.example/oauth/token',
      expect.objectContaining({ body: 'grant_type=client_credentials' })
    )
  })
})
