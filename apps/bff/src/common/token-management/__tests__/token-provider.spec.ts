import { TokenProvider } from '../token-provider'

function provider(isPlatformSignIn: boolean) {
  const tokenStorageService = {
    getAccessToken: jest.fn(async () => 'provider-access-token'),
    getAuthStatus: jest.fn(async () => true),
  }
  return new TokenProvider(tokenStorageService as never, isPlatformSignIn)
}

describe('TokenProvider: the token commerce code acts with', () => {
  it("is the platform's own session token when its sign-in serves the active commerce", async () => {
    await expect(provider(true).getAccessToken()).resolves.toBe(
      'provider-access-token'
    )
  })

  it("is never an outside identity provider's token", async () => {
    const outside = provider(false)

    await expect(outside.getAccessToken()).resolves.toBeUndefined()
    // still signed in: the session is SHOPin's, not the provider's
    await expect(outside.getAuthStatus()).resolves.toBe(true)
  })
})
