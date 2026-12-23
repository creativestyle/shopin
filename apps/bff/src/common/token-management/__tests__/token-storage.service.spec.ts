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
        signIns: { mock: { id: 's1', startedAt: Date.now() } },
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
      sessionCookie({ vault: { acme: other } })
    )

    await service.setTokens(
      { accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 },
      false
    )
    // untouched; read back with usedAt 0 (it has never been written by this BFF): the oldest
    expect(sessionOf(jar).vault.acme).toEqual({ ...other, usedAt: 0 })

    await service.clearTokens()
    expect(sessionOf(jar).vault).toEqual({
      acme: { ...other, usedAt: 0 },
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
        vault: { acme: { isAuthenticated: true, refreshToken: 'r' } },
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
    const other = createService(undefined, {
      commerce: 'mock',
      auth: 'outside',
    })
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
    const outside = createService(undefined, {
      commerce: 'mock',
      auth: 'outside',
    })
    await outside.service.linkCustomer('linked-by-outside')
    const session = outside.jar.get('session')

    const other = createService(session, { commerce: 'mock', auth: 'mock' })
    const same = createService(session, { commerce: 'mock', auth: 'outside' })

    await expect(other.service.getLinkedCustomerId()).resolves.toBeUndefined()
    await expect(same.service.getLinkedCustomerId()).resolves.toBe(
      'linked-by-outside'
    )
  })

  it('never hands a customer linked on one commerce integration to another', async () => {
    const onMock = createService()
    await onMock.service.linkCustomer('mock-customer-1')
    const cookie = onMock.jar.get('session')

    const onAcme = createService(cookie, {
      commerce: 'acme',
      auth: 'mock',
    })
    await expect(onAcme.service.getLinkedCustomerId()).resolves.toBeUndefined()

    // switching back finds it again
    await expect(
      createService(cookie).service.getLinkedCustomerId()
    ).resolves.toBe('mock-customer-1')
  })
})

describe('TokenStorageService: the maximum lifetime of a sign-in', () => {
  const DAY = 24 * 60 * 60 * 1000
  const START = Date.now()
  const at = (days: number) =>
    jest.spyOn(Date, 'now').mockReturnValue(START + days * DAY)
  afterEach(() => jest.restoreAllMocks())

  async function signedInCookie() {
    at(0)
    const { service, jar } = createService()
    await service.setTokens(
      { accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 },
      true
    )
    await service.linkCustomer('c1')
    return jar.get('session')!
  }

  it('ends it 30 days after the sign-in: no tokens, no customer, a guest', async () => {
    const cookie = await signedInCookie()

    at(29.9)
    await expect(createService(cookie).service.getAuthStatus()).resolves.toBe(
      true
    )
    at(30)
    const { service } = createService(cookie)
    await expect(service.getAuthStatus()).resolves.toBeUndefined()
    await expect(service.getRefreshToken()).resolves.toBeUndefined()
    await expect(service.getLinkedCustomerId()).resolves.toBeUndefined()
    await expect(service.getSignIn()).resolves.toBeUndefined()
  })

  it('counts from the sign-in, whatever was refreshed since', async () => {
    const cookie = await signedInCookie()
    at(29)
    const refreshed = createService(cookie)
    const signIn = await refreshed.service.getSignIn()
    await refreshed.service.setAccessToken('a2', 60, true)
    await refreshed.service.setRefreshToken('r2')

    const { service } = createService(refreshed.jar.get('session'))
    await expect(service.getSignIn()).resolves.toEqual(signIn)
    at(30)
    await expect(
      createService(refreshed.jar.get('session')).service.getAuthStatus()
    ).resolves.toBeUndefined()
  })

  it('gives each sign-in an id of its own, with its start and end', async () => {
    const [a, b] = [await signedInCookie(), await signedInCookie()]
    const [first, second] = await Promise.all(
      [a, b].map((cookie) => createService(cookie).service.getSignIn())
    )
    expect(first).toEqual({
      customerId: 'c1',
      session: {
        id: expect.any(String),
        startedAt: START,
        expiresAt: START + 200 * DAY, // the longest lifetime a shop can set, not its own
      },
    })
    expect(second!.session.id).not.toBe(first!.session.id)
  })

  it('leaves nothing of an ended sign-in in a cookie that lives on', async () => {
    const { service, jar } = createService(await signedInCookie())
    await service.ensureAnonymousId()
    await service.clearTokens()
    expect(sessionOf(jar).signIns).toEqual({})
  })

  it('refuses a signed-in cookie without a start; a guest has none and stays', async () => {
    const vault = (isAuthenticated: boolean) => ({
      vault: { mock: { refreshToken: 'r1', isAuthenticated } },
    })
    const old = createService(sessionCookie(vault(true))).service
    await expect(old.getRefreshToken()).resolves.toBeUndefined()

    const guest = createService(sessionCookie(vault(false))).service
    await expect(guest.getRefreshToken()).resolves.toBe('r1')
    await expect(guest.getSignIn()).resolves.toBeUndefined()
  })
})
