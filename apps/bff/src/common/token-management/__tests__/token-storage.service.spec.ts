// this request's commerce provider; a test switches it like the demo switch does per request
const mockServing = { commerce: 'mock' }
jest.mock('../../../data-source/providers', () => ({
  keyOf: (id: string) => id,
  currentProviders: () => ({ providers: mockServing, unavailable: {} }),
}))

import { TokenStorageService } from '../token-storage.service'

/** A vault keyed like the real one: one entry per category and provider. */
function fakeVault() {
  const entries = new Map<string, { accessToken: string; customer: boolean }>()
  const key = (category: string, provider: string) => `${category}.${provider}`
  return {
    entries,
    set: jest.fn(
      async (
        category: string,
        provider: string,
        tokens: { accessToken: string },
        customer: boolean
      ) => void entries.set(key(category, provider), { ...tokens, customer })
    ),
    clear: jest.fn(
      (category: string, provider: string) =>
        void entries.delete(key(category, provider))
    ),
    entry: jest.fn(async (category: string, provider: string) => {
      const e = entries.get(key(category, provider))
      return e && { ...e, expired: false, refreshToken: 'r' }
    }),
  }
}

describe('TokenStorageService: a token session per commerce provider', () => {
  it("keeps each provider's tokens in its own vault entry, so a switch keeps both sessions", async () => {
    const vault = fakeVault()
    const tokens = new TokenStorageService(vault as never)
    const session = { accessToken: 'a', refreshToken: 'r', expiresIn: 60 }

    mockServing.commerce = 'mock'
    await tokens.setTokens({ ...session, accessToken: 'mock-a' }, false)
    mockServing.commerce = 'platform-b'
    expect(await tokens.hasAccessToken()).toBe(false)
    await tokens.setTokens({ ...session, accessToken: 'ct-a' }, true, 'c-1')

    expect([...vault.entries.keys()]).toEqual([
      'commerce.mock',
      'commerce.platform-b',
    ])
    expect(await tokens.getAccessToken()).toBe('ct-a')
    mockServing.commerce = 'mock'
    expect(await tokens.getAccessToken()).toBe('mock-a')
  })

  it("clears only this provider's entry", async () => {
    const vault = fakeVault()
    const tokens = new TokenStorageService(vault as never)
    const session = { accessToken: 'a', refreshToken: 'r', expiresIn: 60 }
    mockServing.commerce = 'platform-b'
    await tokens.setTokens(session, false)
    mockServing.commerce = 'mock'
    await tokens.setTokens(session, false)

    tokens.clearTokens()

    expect([...vault.entries.keys()]).toEqual(['commerce.platform-b'])
  })
})
