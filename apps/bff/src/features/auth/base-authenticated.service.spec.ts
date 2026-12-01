import { BaseAuthenticatedService } from './base-authenticated.service'

/** The base as cart and wishlist use it: `ensureSession` before creating a cart or wishlist. */
class Service extends BaseAuthenticatedService {
  constructor(
    tokenProvider: never,
    tokens: never,
    services: never,
    ports: never
  ) {
    super(tokenProvider, tokens, services, ports)
  }

  ensure() {
    return this.ensureSession()
  }
}

function service(linkedCustomer: string | undefined) {
  const created: unknown[] = []
  const stored: unknown[] = []
  const s = new Service(
    { getAuthStatus: async () => linkedCustomer !== undefined } as never,
    {
      hasAccessToken: async () => false,
      setTokens: async (tokens: unknown) => void stored.push(tokens),
    } as never,
    {} as never,
    {
      commerce: {
        guestSession: {
          createGuestSession: async () => {
            created.push('guest')
            return { accessToken: 'anonymous' }
          },
        },
      },
    } as never
  )
  return { s, created, stored }
}

describe('a guest commerce session is created only for a guest', () => {
  it('a guest without a token gets one before a cart or wishlist is created', async () => {
    const { s, created, stored } = service(undefined)
    await s.ensure()
    expect(created).toEqual(['guest'])
    expect(stored).toEqual([{ accessToken: 'anonymous' }])
  })

  it('a shopper signed in through another identity provider (no commerce token) never gets a guest session', async () => {
    const { s, created, stored } = service('c-1')
    await s.ensure()
    expect(created).toEqual([])
    expect(stored).toEqual([])
  })
})
