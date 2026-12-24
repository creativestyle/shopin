import {
  SocialSignInCookie,
  type StartedSocialSignIn,
} from '../social-sign-in-cookie'

// Reversible stand-in for the JWE (jose is ESM-only and not loadable here); the boot test uses the real one
const seal = (claims: object) =>
  Buffer.from(JSON.stringify(claims)).toString('base64url')
const encryption = {
  encrypt: jest.fn(async (claims: object) => seal(claims)),
  decrypt: jest.fn(async (value: string) =>
    JSON.parse(Buffer.from(value, 'base64url').toString())
  ),
}

function createCookie(value?: string) {
  const jar = new Map<string, string>(
    value === undefined ? [] : [['social_sign_in', value]]
  )
  const cookieService = {
    getCookie: jest.fn((name: string) => jar.get(name)),
    setCookie: jest.fn((name: string, v: string) => jar.set(name, v)),
    clearCookie: jest.fn((name: string) => jar.delete(name)),
    createCookieOptions: jest.fn((maxAge: number) => ({ maxAge })),
  }
  return {
    cookie: new SocialSignInCookie(cookieService as never, encryption as never),
    jar,
    cookieService,
  }
}

const STARTED = {
  state: 's',
  provider: 'social',
  redirectUri: 'https://shop.example/sign-in/social/social',
  verifier: 'v',
}

describe('SocialSignInCookie', () => {
  it('keeps the started sign-in, sealed, for ten minutes, and hands it back once', async () => {
    const { cookie, jar, cookieService } = createCookie()
    await cookie.write(STARTED)

    expect(jar.get('social_sign_in')).not.toContain('https://')
    expect(cookieService.createCookieOptions).toHaveBeenCalledWith(600_000)
    expect(encryption.encrypt).toHaveBeenCalledWith(
      expect.objectContaining(STARTED),
      600_000
    )
    await expect(cookie.take(() => true)).resolves.toEqual(STARTED)
    expect(jar.has('social_sign_in')).toBe(false)
    await expect(cookie.take(() => true)).resolves.toBeUndefined()
  })

  it('leaves the started sign-in waiting for an answer that does not match it', async () => {
    const { cookie, jar } = createCookie()
    await cookie.write(STARTED)
    const matches = jest.fn(
      (started: StartedSocialSignIn) => started.state === 'other'
    )

    await expect(cookie.take(matches)).resolves.toBeUndefined()
    expect(matches).toHaveBeenCalledWith(STARTED)
    expect(jar.has('social_sign_in')).toBe(true)
    await expect(cookie.take(() => true)).resolves.toEqual(STARTED)
  })

  it.each([
    ['tampered with', 'not-json'],
    ['another sealed value, such as a session', seal({ vault: {} })],
    [
      "a sealed value of another purpose's shape",
      seal({ ...STARTED, purpose: 'session' }),
    ],
  ])('reads nothing from a cookie %s, and clears it', async (_, value) => {
    const { cookie, jar } = createCookie(value)

    await expect(cookie.take(() => true)).resolves.toBeUndefined()
    expect(jar.has('social_sign_in')).toBe(false)
  })
})
