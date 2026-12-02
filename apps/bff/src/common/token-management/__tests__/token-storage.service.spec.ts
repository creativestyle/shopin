import { Logger } from '@nestjs/common'
import { TokenStorageService } from '../token-storage.service'

// Reversible stand-in for the JWE (jose is ESM-only and not loadable here); the boot test uses the real one
const seal = (payload: string) => Buffer.from(payload).toString('base64url')
const encryption = {
  encrypt: jest.fn(async (claims: object) => seal(JSON.stringify(claims))),
  decrypt: jest.fn(async (value: string) => {
    if (!/^[\w-]+$/.test(value)) {
      throw new Error('tampered')
    }
    return JSON.parse(Buffer.from(value, 'base64url').toString())
  }),
}

const nowSeconds = () => Math.floor(Date.now() / 1000)

function createService(
  cookie?: string,
  selection: { commerce: string; auth: string } = {
    commerce: 'mock',
    auth: 'mock',
  }
) {
  const jar = new Map<string, string>(cookie ? [['session', cookie]] : [])
  const cookieService = {
    getCookie: jest.fn((name: string) => jar.get(name)),
    setCookie: jest.fn((name: string, value: string) => jar.set(name, value)),
    clearCookie: jest.fn((name: string) => jar.delete(name)),
    createCookieOptions: jest.fn((maxAge: number) => ({ maxAge })),
  }
  const service = new TokenStorageService(
    cookieService as never,
    encryption as never,
    { selection } as never
  )
  return { service, jar, cookieService }
}

/** A session cookie as the BFF writes it, for a given payload. */
function sessionCookie(payload: object, accessExpiresAtSeconds = 0) {
  return `${accessExpiresAtSeconds}_mock.${seal(JSON.stringify(payload))}`
}

const sessionOf = (jar: Map<string, string>) =>
  JSON.parse(
    Buffer.from(jar.get('session')!.split('.')[1]!, 'base64url').toString()
  )

describe('TokenStorageService: one session cookie', () => {
  it('keeps the tokens in the one session cookie, sealed, with the access expiry and its auth integration in front', async () => {
    const { service, jar, cookieService } = createService()

    await service.setTokens(
      { accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 },
      true
    )

    expect([...jar.keys()]).toEqual(['session'])
    const [prefix, sealed] = jar.get('session')!.split('.')
    const [expiry, authId] = prefix!.split('_')
    expect(Number(expiry)).toBeGreaterThanOrEqual(nowSeconds() + 59)
    expect(authId).toBe('mock')
    expect(sealed).not.toContain('a1')
    expect(sessionOf(jar).vault.mock).toMatchObject({
      accessToken: 'a1',
      refreshToken: 'r1',
      isAuthenticated: true,
    })
    // lives as long as the refresh token (200 days), not the access token
    expect(cookieService.createCookieOptions).toHaveBeenCalledWith(
      200 * 24 * 60 * 60 * 1000
    )
  })

  it('reads its tokens and status back in a later request', async () => {
    const first = createService()
    await first.service.setTokens(
      { accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 },
      true
    )

    const { service } = createService(first.jar.get('session'))

    await expect(service.getTokens()).resolves.toEqual({
      accessToken: 'a1',
      refreshToken: 'r1',
    })
    await expect(service.hasAccessToken()).resolves.toBe(true)
    await expect(service.getAuthStatus()).resolves.toBe(true)
  })

  it('drops an expired access token but keeps the refresh token and the signed-in status', async () => {
    const { service } = createService(
      sessionCookie({
        vault: {
          mock: {
            accessToken: 'a1',
            accessExpiresAt: Date.now() - 1000,
            refreshToken: 'r1',
            isAuthenticated: true,
          },
        },
      })
    )

    await expect(service.getAccessToken()).resolves.toBeUndefined()
    await expect(service.getRefreshToken()).resolves.toBe('r1')
    // a refresh now keeps the customer signed in
    await expect(service.getAuthStatus()).resolves.toBe(true)
  })

  it("keeps another auth integration's tokens when this one's change or end", async () => {
    const other = {
      accessToken: 'ct-a',
      accessExpiresAt: Date.now() + 60_000,
      refreshToken: 'ct-r',
      isAuthenticated: true,
    }
    const { service, jar } = createService(
      sessionCookie({ vault: { commercetools: other } })
    )

    await service.setTokens(
      { accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 },
      false
    )
    // untouched; read back with usedAt 0 (it has never been written by this BFF): the oldest
    expect(sessionOf(jar).vault.commercetools).toEqual({ ...other, usedAt: 0 })

    await service.clearTokens()
    expect(sessionOf(jar).vault).toEqual({
      commercetools: { ...other, usedAt: 0 },
    })
  })

  it('removes the cookie when the last session ends, and at sign-out', async () => {
    const ended = createService()
    await ended.service.setTokens(
      { accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 },
      true
    )
    await ended.service.clearTokens()
    expect(ended.jar.has('session')).toBe(false)

    const signedOut = createService(
      sessionCookie({
        vault: { commercetools: { isAuthenticated: true, refreshToken: 'r' } },
      })
    )
    signedOut.service.clearAllTokens()
    expect(signedOut.jar.has('session')).toBe(false)
    await expect(signedOut.service.getRefreshToken()).resolves.toBeUndefined()
  })

  it.each([
    ['a tampered cookie', `${nowSeconds() + 60}_mock.not+sealed`],
    ['a payload of another shape', sessionCookie({ tokens: ['a1'] })],
  ])('treats %s as no session and clears it', async (_, cookie) => {
    const { service, cookieService } = createService(cookie)

    await expect(service.getTokens()).resolves.toEqual({
      accessToken: undefined,
      refreshToken: undefined,
    })
    expect(cookieService.clearCookie).toHaveBeenCalledWith('session')
  })

  it('clears the token cookies of before the session cookie once, and only those present', async () => {
    const { service, jar, cookieService } = createService()
    for (const name of [
      'access_token',
      'refresh_token-mock',
      'cart-guest-en',
    ]) {
      jar.set(name, 'old')
    }

    await service.getTokens()
    await service.getTokens()

    expect(cookieService.clearCookie.mock.calls).toEqual([
      ['access_token'],
      ['refresh_token-mock'],
    ])
    expect([...jar.keys()]).toEqual(['cart-guest-en'])
  })

  it('logs why it cleared an unreadable cookie, never the cookie itself', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const cookie = `${nowSeconds() + 60}_mock.not+sealed`
    const { service } = createService(cookie)

    await service.getTokens()

    expect(warn).toHaveBeenCalledTimes(1)
    const [line] = warn.mock.calls[0]!
    expect(line).toContain('tampered')
    expect(line).not.toContain('not+sealed')
    warn.mockRestore()
  })

  it('leaves the session as it was when encryption fails: nothing is written before it succeeds', async () => {
    const other = createService(undefined, { commerce: 'mock', auth: 'auth0' })
    await other.service.setTokens(
      { accessToken: 'a0', refreshToken: 'r0', expiresIn: 60 },
      true
    )
    const before = other.jar.get('session')
    const { service, jar, cookieService } = createService(before)
    encryption.encrypt.mockRejectedValueOnce(new Error('no key'))

    await expect(
      service.setTokens(
        { accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 },
        true
      )
    ).rejects.toThrow('no key')
    expect(cookieService.clearCookie).not.toHaveBeenCalled()
    expect(jar.get('session')).toBe(before)
  })

  it('hands the linked customer only to the sign-in that linked it', async () => {
    const auth0 = createService(undefined, { commerce: 'mock', auth: 'auth0' })
    await auth0.service.linkCustomer('linked-by-auth0')
    const session = auth0.jar.get('session')

    const other = createService(session, { commerce: 'mock', auth: 'mock' })
    const same = createService(session, { commerce: 'mock', auth: 'auth0' })

    await expect(other.service.getLinkedCustomerId()).resolves.toBeUndefined()
    await expect(same.service.getLinkedCustomerId()).resolves.toBe(
      'linked-by-auth0'
    )
  })

  it('never hands a customer linked on one commerce integration to another', async () => {
    const onMock = createService()
    await onMock.service.linkCustomer('mock-customer-1')
    const cookie = onMock.jar.get('session')

    const onCommercetools = createService(cookie, {
      commerce: 'commercetools',
      auth: 'mock',
    })
    await expect(
      onCommercetools.service.getLinkedCustomerId()
    ).resolves.toBeUndefined()

    // switching back finds it again
    await expect(
      createService(cookie).service.getLinkedCustomerId()
    ).resolves.toBe('mock-customer-1')
  })
})
