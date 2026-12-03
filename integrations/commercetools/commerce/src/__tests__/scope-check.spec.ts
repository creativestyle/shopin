import { Logger } from '@nestjs/common'
import { CommercetoolsScopeCheck, missingScopes } from '../scope-check'
import { cartFields } from '../cart-fields'

const config = {
  getOrThrow: (name: string) =>
    ({
      COMMERCETOOLS_PROJECT_KEY: 'shop',
      COMMERCETOOLS_CLIENT_ID: 'id',
      COMMERCETOOLS_CLIENT_SECRET: 'secret',
      COMMERCETOOLS_AUTH_URL: 'https://auth.example',
    })[name],
}

const granted = (...scopes: string[]) =>
  scopes.map((scope) => `${scope}:shop`).join(' ')

// Customer and guest tokens, and the server's own calls: every commercetools shop
const ALWAYS = [
  'view_published_products',
  'manage_my_payments',
  'manage_my_orders',
  'manage_my_profile',
  'manage_my_shopping_lists',
  'create_anonymous_token',
  'view_categories',
  'view_products',
  'view_stores',
  'view_project_settings',
  'manage_customers',
  'view_customers',
]
// Customers and guests commercetools did not sign in: the project API on their behalf
const OUTSIDE_SIGN_IN = [
  'manage_orders',
  'manage_shopping_lists',
  'manage_payments',
  'view_shipping_methods or view_orders',
]

describe('commercetools start-up scope check', () => {
  it("with commercetools' own sign-in only: names the token and server scopes, not the outside sign-in's", () => {
    expect(missingScopes('', 'shop', false)).toEqual(ALWAYS)
    expect(missingScopes(granted(...ALWAYS), 'shop', false)).toEqual([])
  })

  it('with a sign-in that is not commercetools’ own: names the outside sign-in’s scopes too', () => {
    expect(missingScopes('', 'shop', true)).toEqual([
      ...ALWAYS,
      ...OUTSIDE_SIGN_IN,
    ])
    expect(
      missingScopes(
        granted(
          ...ALWAYS,
          'manage_orders',
          'manage_shopping_lists',
          'manage_payments',
          'view_orders'
        ),
        'shop',
        true
      )
    ).toEqual([])
  })

  it('names view_types once the shop declares a cart field', () => {
    const declared = cartFields.writable
    Object.assign(cartFields, { writable: ['giftMessage'] })
    try {
      expect(missingScopes(granted(...ALWAYS), 'shop', false)).toEqual([
        'view_types',
      ])
    } finally {
      Object.assign(cartFields, { writable: declared })
    }
  })

  it('manage_project covers everything; a scope of another project does not count', () => {
    expect(missingScopes(granted('manage_project'), 'shop', true)).toEqual([])
    expect(missingScopes('manage_project:other', 'shop', true)).toHaveLength(
      ALWAYS.length + OUTSIDE_SIGN_IN.length
    )
  })

  it("asks for the client's token at start and names what is missing", async () => {
    const fetchToken = jest.fn(async () => ({
      ok: true,
      json: async () => ({ scope: granted(...ALWAYS, 'manage_orders') }),
    }))

    const missing = await new CommercetoolsScopeCheck(
      config as never,
      true
    ).onModuleInit(fetchToken as never)

    expect(missing).toEqual([
      'manage_shopping_lists',
      'manage_payments',
      'view_shipping_methods or view_orders',
    ])
    expect(fetchToken).toHaveBeenCalledWith(
      'https://auth.example/oauth/token',
      expect.objectContaining({
        body: 'grant_type=client_credentials',
        // a hanging auth server does not hold up the start
        signal: expect.any(AbortSignal),
      })
    )
  })

  it('reports refused credentials as such, not as missing scopes', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const fetchToken = jest.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'invalid_client' }),
    }))

    const missing = await new CommercetoolsScopeCheck(
      config as never,
      true
    ).onModuleInit(fetchToken as never)

    expect(missing).toEqual([])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('401'))
    warn.mockRestore()
  })
})
