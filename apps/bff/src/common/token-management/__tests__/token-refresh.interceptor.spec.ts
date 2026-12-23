import {
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common'
import type { CallHandler, ExecutionContext } from '@nestjs/common'
import { INVALID_CURRENT_PASSWORD_CODE } from '@core/contracts/customer/customer'
import { firstValueFrom, of, throwError } from 'rxjs'
import { TokenRefreshInterceptor } from '../token-refresh.interceptor'

function setup() {
  const refreshTokenService = {
    refreshToken: jest.fn().mockResolvedValue({
      accessToken: 'new-access',
      expiresIn: 3600,
    }),
  }
  const tokenStorageService = {
    getAccessToken: jest.fn().mockResolvedValue('access'),
    getRefreshToken: jest.fn().mockResolvedValue('refresh'),
    getAuthStatus: jest.fn().mockResolvedValue(true),
    getSignIn: jest.fn(),
    setAccessToken: jest.fn(),
    setRefreshToken: jest.fn(),
    clearTokens: jest.fn().mockResolvedValue(undefined),
  }
  const cartIdService = { deleteAllCartIds: jest.fn() }
  const interceptor = new TokenRefreshInterceptor(
    { getAuthServices: () => ({ refreshTokenService }) } as never,
    tokenStorageService as never,
    cartIdService as never,
    {} as never,
    { log: jest.fn() } as never
  )
  const request = { headers: {} }
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext

  return { interceptor, context, refreshTokenService, tokenStorageService }
}

function failingHandler(error: unknown) {
  return { handle: jest.fn(() => throwError(() => error)) } as CallHandler & {
    handle: jest.Mock
  }
}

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
})

describe('TokenRefreshInterceptor: the list of ended sessions', () => {
  const session = { id: 's1', startedAt: 1, expiresAt: 2 }

  function setupSignedIn(isSessionEnded: jest.Mock, platformSignIn = false) {
    const refreshToken = jest.fn()
    const tokenStorageService = {
      getSignIn: jest.fn().mockResolvedValue({ customerId: 'c1', session }),
      getAccessToken: jest.fn().mockResolvedValue('access'),
      getRefreshToken: jest.fn().mockResolvedValue('refresh'),
      clearTokens: jest.fn(),
    }
    const interceptor = new TokenRefreshInterceptor(
      {
        isPlatformSignIn: () => platformSignIn,
        getServices: () => ({ customerLinkService: { isSessionEnded } }),
        getAuthServices: () => ({ refreshTokenService: { refreshToken } }),
      } as never,
      tokenStorageService as never,
      { deleteAllCartIds: jest.fn() } as never,
      {} as never,
      { log: jest.fn() } as never
    )
    const next = { handle: jest.fn(() => of('answer')) }
    const run = async () =>
      firstValueFrom(
        await interceptor.intercept(
          {
            switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
          } as never,
          next
        )
      )
    return { run, next, tokenStorageService, refreshToken }
  }

  it('answers an ended session as signed out, asking once per request', async () => {
    const isSessionEnded = jest.fn().mockResolvedValue(true)
    const { run, tokenStorageService } = setupSignedIn(isSessionEnded)

    await expect(run()).resolves.toBe('answer')

    expect(isSessionEnded.mock.calls).toEqual([['c1', session]])
    expect(tokenStorageService.clearTokens).toHaveBeenCalledTimes(1)
  })

  it('leaves a session alone that nobody ended', async () => {
    const { run, tokenStorageService } = setupSignedIn(
      jest.fn().mockResolvedValue(false)
    )
    await expect(run()).resolves.toBe('answer')
    expect(tokenStorageService.clearTokens).not.toHaveBeenCalled()
  })

  it("never asks for the platform's own sign-in", async () => {
    const isSessionEnded = jest.fn()
    await setupSignedIn(isSessionEnded, true).run()
    expect(isSessionEnded).not.toHaveBeenCalled()
  })

  // a 401 from the handler is refreshed and replayed; one from the check must not get past it that way
  it.each([503, 401])(
    'fails the request when the list answers %d: no handler, no refresh, the session kept',
    async (statusCode) => {
      const error = Object.assign(new Error('list'), { statusCode })
      const { run, next, tokenStorageService, refreshToken } = setupSignedIn(
        jest.fn().mockRejectedValue(error)
      )

      await expect(run()).rejects.toBe(error)

      expect(next.handle).not.toHaveBeenCalled()
      expect(refreshToken).not.toHaveBeenCalled()
      expect(tokenStorageService.clearTokens).not.toHaveBeenCalled()
    }
  )
})
