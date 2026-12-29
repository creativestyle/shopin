import type { Identity, SignInResult } from '@core/contracts/auth/identity'
import type { SocialSignInService } from '@core/contracts/core/data-source-interfaces'
import { GUARDS_METADATA } from '@nestjs/common/constants'
import { CsrfGuard } from '../../csrf/csrf.guard'
import { AuthController } from '../auth.controller'
import { AuthService } from '../auth.service'

const identity: Identity = {
  provider: 'social',
  subject: 's-1',
  email: 'ada@example.com',
  emailVerified: false,
}
const signedIn: SignInResult = {
  success: true,
  identity,
  accessToken: 'a',
  refreshToken: 'r',
  expiresIn: 60,
}
const START = {
  provider: 'social',
  redirectUri: 'https://shop.example/sign-in/social/social',
  state: 's',
}
const REQUEST = {
  provider: 'social',
  redirectUri: 'https://shop.example/sign-in/social/social',
  params: { code: 'c', state: 's' },
  verifier: 'v',
}

function createService(
  socialSignInService: SocialSignInService | undefined,
  platformSignIn = false
) {
  const tokenStorageService = {
    getAnonymousId: jest.fn(async () => 'anon-1'),
    setTokens: jest.fn(),
    linkCustomer: jest.fn(),
  }
  const customerLinkService = {
    customerFor: jest.fn(async () => 'customer-1'),
  }
  const adoptGuest = jest.fn()
  const service = new AuthService(
    {
      getAuthServices: () => ({ socialSignInService }),
      getServices: () => ({ customerLinkService: { adoptGuest } }),
      isPlatformSignIn: () => platformSignIn,
    } as never,
    tokenStorageService as never,
    {} as never,
    {} as never,
    customerLinkService as never
  )
  return { service, tokenStorageService, customerLinkService, adoptGuest }
}

const social = (
  complete: SocialSignInService['complete'] = async () => signedIn
) => ({
  providers: [{ id: 'social', name: 'Social' }],
  start: jest.fn(async () => ({ url: 'https://provider.example/authorize' })),
  complete: jest.fn(complete),
})

describe('AuthService social sign-in', () => {
  it('starts only with a provider the sign-in declares', async () => {
    const provider = social()
    const { service } = createService(provider)

    await expect(
      service.startSocialSignIn({ ...START, provider: 'other' })
    ).rejects.toMatchObject({ status: 404 })
    expect(provider.start).not.toHaveBeenCalled()
    await expect(
      createService(undefined).service.startSocialSignIn(START)
    ).rejects.toMatchObject({ status: 404 })

    await expect(service.startSocialSignIn(START)).resolves.toEqual({
      url: 'https://provider.example/authorize',
    })
  })

  it('completes with the social rule: the link it offers and the sign-in itself, then stores the session as a sign-in does', async () => {
    const provider = social()
    const { service, customerLinkService, tokenStorageService, adoptGuest } =
      createService(provider)

    await expect(service.completeSocialSignIn(REQUEST)).resolves.toEqual({
      success: true,
      statusCode: undefined,
    })

    const [request, link] = provider.complete.mock.calls[0]!
    expect(request).toEqual(REQUEST)
    await link(identity)
    expect(customerLinkService.customerFor).toHaveBeenCalledWith(
      { identity },
      true
    )
    expect(customerLinkService.customerFor).toHaveBeenCalledWith(signedIn, true)
    expect(adoptGuest).toHaveBeenCalledWith('anon-1', 'customer-1')
    expect(tokenStorageService.setTokens).toHaveBeenCalledWith(
      { accessToken: 'a', refreshToken: 'r', expiresIn: 60 },
      true
    )
    expect(tokenStorageService.linkCustomer).toHaveBeenCalledWith('customer-1')
  })

  it('stores nothing when the provider refuses the answer', async () => {
    const refusal = Object.assign(new Error('refused'), { status: 401 })
    const { service, tokenStorageService } = createService(
      social(async () => {
        throw refusal
      })
    )

    await expect(service.completeSocialSignIn(REQUEST)).rejects.toBe(refusal)
    expect(tokenStorageService.setTokens).not.toHaveBeenCalled()
    expect(tokenStorageService.linkCustomer).not.toHaveBeenCalled()
  })
})

function createController({
  frontendUrl = 'https://shop.example/',
  started,
}: {
  frontendUrl?: string
  started?: {
    state: string
    provider: string
    redirectUri: string
    verifier?: string
  }
} = {}) {
  const authService = {
    startSocialSignIn: jest.fn(async () => ({
      url: 'https://provider.example/authorize',
      verifier: 'v',
    })),
    completeSocialSignIn: jest.fn(async () => ({ success: true })),
  }
  const cookie = {
    write: jest.fn(),
    take: jest.fn(
      async (matches: (waiting: typeof started & object) => boolean) =>
        started && matches(started) ? started : undefined
    ),
  }
  const recorder = () =>
    new Proxy({}, { get: () => async () => undefined }) as never
  const controller = new AuthController(
    authService as never,
    recorder(),
    recorder(),
    recorder(),
    recorder(),
    { log: jest.fn() } as never,
    cookie as never,
    { get: () => frontendUrl } as never
  )
  return { controller, authService, cookie }
}

const STARTED = {
  state: 'the-state',
  provider: 'social',
  redirectUri: 'https://shop.example/sign-in/social/social',
  verifier: 'v',
}
const req = { headers: {} } as never

describe('AuthController social sign-in', () => {
  it("starts with a fresh state and the storefront's return page as redirect URI, kept in the browser's cookie", async () => {
    const { controller, authService, cookie } = createController()

    await expect(controller.startSocialSignIn('social')).resolves.toEqual({
      url: 'https://provider.example/authorize',
    })

    const [{ state, redirectUri }] = authService.startSocialSignIn.mock
      .calls[0] as unknown as [{ state: string; redirectUri: string }]
    expect(redirectUri).toBe('https://shop.example/sign-in/social/social')
    expect(state).toMatch(/^[\w-]{43}$/)
    expect(cookie.write).toHaveBeenCalledWith({
      state,
      provider: 'social',
      redirectUri,
      verifier: 'v',
    })
    await controller.startSocialSignIn('social')
    expect(
      (
        authService.startSocialSignIn.mock.calls[1] as unknown as [
          { state: string },
        ]
      )[0].state
    ).not.toBe(state)
  })

  it('starts nothing without FRONTEND_URL', async () => {
    const { controller, authService, cookie } = createController({
      frontendUrl: '',
    })

    await expect(controller.startSocialSignIn('social')).rejects.toThrow(
      'FRONTEND_URL'
    )
    expect(authService.startSocialSignIn).not.toHaveBeenCalled()
    expect(cookie.write).not.toHaveBeenCalled()
  })

  it('completes the sign-in this browser started, with its redirect URI and verifier', async () => {
    const { controller, authService } = createController({ started: STARTED })
    const params = { code: 'c', state: 'the-state' }

    await expect(
      controller.completeSocialSignIn(req, 'social', { params })
    ).resolves.toEqual({ success: true })
    expect(authService.completeSocialSignIn).toHaveBeenCalledWith({
      provider: 'social',
      redirectUri: STARTED.redirectUri,
      params,
      verifier: 'v',
    })
  })

  it.each([
    ['none was started in this browser', undefined, 'social', 'the-state'],
    ['it was started with another provider', STARTED, 'other', 'the-state'],
    ['the answer carries another state', STARTED, 'social', 'the-statf'],
    ['the answer carries a longer state', STARTED, 'social', 'the-state-2'],
    ['the answer carries no state', STARTED, 'social', undefined],
  ])(
    'refuses an answer with 400 when %s',
    async (_, started, provider, state) => {
      const { controller, authService, cookie } = createController({ started })

      await expect(
        controller.completeSocialSignIn(req, provider, {
          params: { code: 'c', ...(state ? { state } : {}) },
        })
      ).rejects.toMatchObject({ status: 400 })
      expect(cookie.take).toHaveBeenCalledTimes(1)
      expect(authService.completeSocialSignIn).not.toHaveBeenCalled()
    }
  )

  it.each(['startSocialSignIn', 'completeSocialSignIn'] as const)(
    '%s is protected by the CSRF guard and the secure rate limit',
    (route) => {
      const handler = AuthController.prototype[route]

      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(CsrfGuard)
      expect(Reflect.getMetadataKeys(AuthController)).toContain(
        'THROTTLER:LIMITsecure'
      )
    }
  )
})
