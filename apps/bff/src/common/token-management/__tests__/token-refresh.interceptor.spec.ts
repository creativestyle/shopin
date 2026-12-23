import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import type { CallHandler, ExecutionContext } from '@nestjs/common'
import { SIGNED_OUT_CODE } from '@core/contracts/auth/signed-out'
import {
  CustomerGoneError,
  INVALID_CURRENT_PASSWORD_CODE,
} from '@core/contracts/customer/customer'
import { firstValueFrom, of, throwError } from 'rxjs'
import { TokenRefreshInterceptor } from '../token-refresh.interceptor'

/** `expired`: the session's access token has expired, so the request refreshes it first. */
function setup({ signedIn = true, expired = false } = {}) {
  const accessToken = expired ? undefined : 'access'
  const refreshTokenService = {
    refreshToken: jest.fn().mockResolvedValue({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      expiresIn: 3600,
    }),
  }
  const endSignInService = { endSignIn: jest.fn().mockResolvedValue(undefined) }
  const logoutService = { logout: jest.fn().mockResolvedValue(undefined) }
  const customerService = {
    getCurrentCustomer: jest.fn().mockResolvedValue({ id: 'customer-1' }),
  }
  const setAccessToken = jest.fn()
  const setRefreshToken = jest.fn()
  const tokenStorageService = {
    getAccessToken: jest.fn().mockResolvedValue(accessToken),
    getRefreshToken: jest.fn().mockResolvedValue('refresh'),
    getAuthStatus: jest.fn().mockResolvedValue(signedIn),
    // the tokens last stored, as the session cookie holds them
    getTokens: jest.fn(async () => ({
      accessToken: setAccessToken.mock.calls.at(-1)?.[0] ?? accessToken,
      refreshToken: setRefreshToken.mock.calls.at(-1)?.[0] ?? 'refresh',
    })),
    setAccessToken,
    setRefreshToken,
    clearTokens: jest.fn().mockResolvedValue(undefined),
  }
  const cartIdService = { deleteAllCartIds: jest.fn() }
  const wishlistIdService = { deleteLoggedInWishlistId: jest.fn() }
  const interceptor = new TokenRefreshInterceptor(
    {
      getAuthServices: () => ({
        refreshTokenService,
        endSignInService,
        logoutService,
      }),
      getServices: () => ({ customerService }),
    } as never,
    tokenStorageService as never,
    cartIdService as never,
    {} as never,
    { log: jest.fn() } as never,
    wishlistIdService as never
  )
  const request = { headers: {} }
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext

  return {
    interceptor,
    context,
    refreshTokenService,
    endSignInService,
    logoutService,
    customerService,
    tokenStorageService,
    cartIdService,
    wishlistIdService,
  }
}

function failingHandler(error: unknown) {
  return { handle: jest.fn(() => throwError(() => error)) } as CallHandler & {
    handle: jest.Mock
  }
}

/** A handler that answers `value`, so a request that is not signed out goes through. */
function answeringHandler(value: unknown) {
  return { handle: jest.fn(() => of(value)) } as CallHandler & {
    handle: jest.Mock
  }
}

/** The error the request ends with. */
async function failure(
  interceptor: TokenRefreshInterceptor,
  context: ExecutionContext,
  next: CallHandler
) {
  return firstValueFrom(await interceptor.intercept(context, next)).then(
    () => {
      throw new Error('expected the request to fail')
    },
    (error: unknown) => error
  )
}

const codeOf = (error: unknown) =>
  error instanceof HttpException
    ? (error.getResponse() as { code?: unknown }).code
    : undefined

describe('TokenRefreshInterceptor.intercept', () => {
  it('refreshes and replays the request on an expired session; when the replay fails too, ends the session with a 401', async () => {
    const { interceptor, context, refreshTokenService, tokenStorageService } =
      setup()
    const next = failingHandler(new UnauthorizedException())

    await expect(
      firstValueFrom(await interceptor.intercept(context, next))
    ).rejects.toBeInstanceOf(UnauthorizedException)

    expect(refreshTokenService.refreshToken).toHaveBeenCalledTimes(1)
    expect(next.handle).toHaveBeenCalledTimes(2)
    expect(tokenStorageService.clearTokens).toHaveBeenCalledTimes(1)
  })

  it('passes a wrong current password through without refresh, replay or logout', async () => {
    const { interceptor, context, refreshTokenService, tokenStorageService } =
      setup()
    // what any integration throws for a wrong current password: a 400 with the contract's code
    const error = new HttpException(
      {
        statusCode: HttpStatus.BAD_REQUEST,
        code: INVALID_CURRENT_PASSWORD_CODE,
      },
      HttpStatus.BAD_REQUEST
    )
    const next = failingHandler(error)

    await expect(
      firstValueFrom(await interceptor.intercept(context, next))
    ).rejects.toBe(error)

    expect(refreshTokenService.refreshToken).not.toHaveBeenCalled()
    expect(tokenStorageService.clearTokens).not.toHaveBeenCalled()
    expect(next.handle).toHaveBeenCalledTimes(1)
  })

  describe.each([
    ['its refresh is refused', 'refused'],
    ['it has no refresh token', 'none'],
  ] as const)('ends a session when %s', (_, refresh) => {
    function refusedSetup(signedIn: boolean) {
      const found = setup({ signedIn })
      if (refresh === 'refused') {
        found.refreshTokenService.refreshToken.mockRejectedValue(
          new UnauthorizedException()
        )
      } else {
        found.tokenStorageService.getRefreshToken.mockResolvedValue(undefined)
      }
      return found
    }

    it('signed in: with the signed-out code, its cart and signed-in wishlist cookies gone too', async () => {
      const {
        interceptor,
        context,
        tokenStorageService,
        cartIdService,
        wishlistIdService,
      } = refusedSetup(true)

      const error = await failure(
        interceptor,
        context,
        failingHandler(new UnauthorizedException())
      )

      expect(codeOf(error)).toBe(SIGNED_OUT_CODE)
      expect(tokenStorageService.clearTokens).toHaveBeenCalledTimes(1)
      expect(cartIdService.deleteAllCartIds).toHaveBeenCalledTimes(1)
      expect(wishlistIdService.deleteLoggedInWishlistId).toHaveBeenCalledTimes(
        1
      )
    })

    it("a guest's: with no code, its wishlist cookie kept", async () => {
      const { interceptor, context, tokenStorageService, wishlistIdService } =
        refusedSetup(false)

      const error = await failure(
        interceptor,
        context,
        failingHandler(new UnauthorizedException())
      )

      expect(error).toBeInstanceOf(UnauthorizedException)
      expect(codeOf(error)).toBeUndefined()
      expect(tokenStorageService.clearTokens).toHaveBeenCalled()
      expect(wishlistIdService.deleteLoggedInWishlistId).not.toHaveBeenCalled()
    })
  })
})

describe('TokenRefreshInterceptor and a customer the platform removed', () => {
  it("ends the identity's sign-in once with the session's own tokens, revokes the refresh check's, then ends this session with the signed-out 401", async () => {
    const {
      interceptor,
      context,
      refreshTokenService,
      endSignInService,
      logoutService,
      tokenStorageService,
      cartIdService,
      wishlistIdService,
    } = setup()
    const next = failingHandler(new CustomerGoneError())

    const error = await failure(interceptor, context, next)

    expect(codeOf(error)).toBe(SIGNED_OUT_CODE)
    expect((error as HttpException).getStatus()).toBe(401)
    expect(refreshTokenService.refreshToken).toHaveBeenCalledWith({
      refreshToken: 'refresh',
    })
    expect(endSignInService.endSignIn).toHaveBeenCalledTimes(1)
    // the session's access token, still live: one the check rotated the refresh token of
    expect(endSignInService.endSignIn).toHaveBeenCalledWith({
      accessToken: 'access',
      refreshToken: 'new-refresh',
    })
    expect(logoutService.logout).toHaveBeenCalledWith({
      accessToken: 'new-access',
    })
    expect(tokenStorageService.clearTokens).toHaveBeenCalledTimes(1)
    expect(cartIdService.deleteAllCartIds).toHaveBeenCalledTimes(1)
    expect(wishlistIdService.deleteLoggedInWishlistId).toHaveBeenCalledTimes(1)
    expect(next.handle).toHaveBeenCalledTimes(1)
  })

  it("ends the sign-in with the refresh check's token when the session's own has expired", async () => {
    const {
      interceptor,
      context,
      endSignInService,
      logoutService,
      tokenStorageService,
    } = setup()
    tokenStorageService.getTokens.mockResolvedValueOnce({
      accessToken: undefined,
      refreshToken: 'refresh',
    })

    await failure(interceptor, context, failingHandler(new CustomerGoneError()))

    expect(endSignInService.endSignIn).toHaveBeenCalledWith({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    })
    expect(logoutService.logout).not.toHaveBeenCalled()
  })

  it('does not ask the auth integration again when the refresh check is refused: another device ended the sign-in', async () => {
    const {
      interceptor,
      context,
      refreshTokenService,
      endSignInService,
      tokenStorageService,
    } = setup()
    refreshTokenService.refreshToken.mockRejectedValue(
      new UnauthorizedException()
    )

    const error = await failure(
      interceptor,
      context,
      failingHandler(new CustomerGoneError())
    )

    expect(codeOf(error)).toBe(SIGNED_OUT_CODE)
    expect(endSignInService.endSignIn).not.toHaveBeenCalled()
    expect(tokenStorageService.clearTokens).toHaveBeenCalledTimes(1)
  })

  it('ends the sign-in with the tokens at hand when the refresh check cannot tell', async () => {
    const { interceptor, context, refreshTokenService, endSignInService } =
      setup()
    refreshTokenService.refreshToken.mockRejectedValue(
      new ServiceUnavailableException()
    )

    await failure(interceptor, context, failingHandler(new CustomerGoneError()))

    expect(endSignInService.endSignIn).toHaveBeenCalledWith({
      accessToken: 'access',
      refreshToken: 'refresh',
    })
  })

  it('signs a signed-in customer the platform removed out at the refresh after a 401, without replaying the request', async () => {
    const {
      interceptor,
      context,
      refreshTokenService,
      endSignInService,
      customerService,
    } = setup()
    customerService.getCurrentCustomer.mockRejectedValue(
      new CustomerGoneError()
    )
    const next = failingHandler(new UnauthorizedException())

    const error = await failure(interceptor, context, next)

    expect(codeOf(error)).toBe(SIGNED_OUT_CODE)
    expect(refreshTokenService.refreshToken).toHaveBeenCalledTimes(1)
    expect(endSignInService.endSignIn).toHaveBeenCalledTimes(1)
    expect(endSignInService.endSignIn).toHaveBeenCalledWith({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    })
    expect(next.handle).toHaveBeenCalledTimes(1)
  })

  it('signs the shopper out even when the auth integration fails to end the sign-in', async () => {
    const { interceptor, context, endSignInService, tokenStorageService } =
      setup()
    endSignInService.endSignIn.mockRejectedValue(new Error('provider down'))

    const error = await failure(
      interceptor,
      context,
      failingHandler(new CustomerGoneError())
    )

    expect(codeOf(error)).toBe(SIGNED_OUT_CODE)
    expect(tokenStorageService.clearTokens).toHaveBeenCalledTimes(1)
  })

  it('signs a customer gone at the replay after a refresh out without another refresh', async () => {
    const { interceptor, context, refreshTokenService, endSignInService } =
      setup()
    const next = {
      handle: jest
        .fn()
        .mockReturnValueOnce(throwError(() => new UnauthorizedException()))
        .mockReturnValueOnce(throwError(() => new CustomerGoneError())),
    }

    const error = await failure(interceptor, context, next)

    expect(codeOf(error)).toBe(SIGNED_OUT_CODE)
    expect(refreshTokenService.refreshToken).toHaveBeenCalledTimes(1)
    expect(endSignInService.endSignIn).toHaveBeenCalledWith({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    })
  })
})

describe('TokenRefreshInterceptor refresh check', () => {
  it('signs a signed-in customer the platform removed out at the refresh, ending the sign-in with the new tokens', async () => {
    const {
      interceptor,
      context,
      refreshTokenService,
      endSignInService,
      customerService,
    } = setup({ expired: true })
    customerService.getCurrentCustomer.mockRejectedValue(
      new CustomerGoneError()
    )
    const next = answeringHandler('page')

    const error = await failure(interceptor, context, next)

    expect(codeOf(error)).toBe(SIGNED_OUT_CODE)
    expect(refreshTokenService.refreshToken).toHaveBeenCalledTimes(1)
    expect(endSignInService.endSignIn).toHaveBeenCalledTimes(1)
    expect(endSignInService.endSignIn).toHaveBeenCalledWith({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    })
    expect(next.handle).not.toHaveBeenCalled()
  })

  it.each([
    ['the commerce platform is down', new ServiceUnavailableException()],
    ['the read fails for any other reason', new Error('read failed')],
  ])('keeps the refresh when %s', async (_, readError) => {
    const {
      interceptor,
      context,
      endSignInService,
      customerService,
      tokenStorageService,
    } = setup({ expired: true })
    customerService.getCurrentCustomer.mockRejectedValue(readError)
    const next = answeringHandler('page')

    await expect(
      firstValueFrom(await interceptor.intercept(context, next))
    ).resolves.toBe('page')

    expect(customerService.getCurrentCustomer).toHaveBeenCalledTimes(1)
    expect(endSignInService.endSignIn).not.toHaveBeenCalled()
    expect(tokenStorageService.clearTokens).not.toHaveBeenCalled()
  })

  it("reads no customer when refreshing a guest's session", async () => {
    const { interceptor, context, customerService } = setup({
      signedIn: false,
      expired: true,
    })

    await expect(
      firstValueFrom(
        await interceptor.intercept(context, answeringHandler('page'))
      )
    ).resolves.toBe('page')

    expect(customerService.getCurrentCustomer).not.toHaveBeenCalled()
  })
})
