import {
  Injectable,
  Logger,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  UnauthorizedException,
} from '@nestjs/common'
import { Observable, throwError, from } from 'rxjs'
import { catchError, switchMap, tap } from 'rxjs/operators'
import type { LogoutRequest } from '@core/contracts/auth/logout'
import { SIGNED_OUT_CODE } from '@core/contracts/auth/signed-out'
import { CustomerGoneError } from '@core/contracts/customer/customer'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { TokenStorageService } from './token-storage.service'
import { CartIdService } from '../../features/cart-id/cart-id.service'
import { WishlistIdService } from '../../features/wishlist-id/wishlist-id.service'
import { TokenProvider } from './token-provider'
import { AuthLoggerService, authLogContextFromRequest } from '../auth-logging'

/** The 401 of a signed-in session the BFF ended: the storefront shows the signed-out state with its message. */
const signedOut = () =>
  new UnauthorizedException({ message: 'Signed out', code: SIGNED_OUT_CODE })

const isSignedOut = (error: unknown) =>
  error instanceof UnauthorizedException &&
  (error.getResponse() as { code?: unknown }).code === SIGNED_OUT_CODE

@Injectable()
export class TokenRefreshInterceptor implements NestInterceptor<
  unknown,
  unknown
> {
  private readonly REFRESH_ATTEMPTED_KEY = Symbol('refreshAttempted')
  private readonly logger = new Logger(TokenRefreshInterceptor.name)

  constructor(
    protected readonly dataSourceFactory: DataSourceFactory,
    protected readonly tokenStorageService: TokenStorageService,
    protected readonly cartIdService: CartIdService,
    protected readonly tokenProvider: TokenProvider,
    protected readonly authLogger: AuthLoggerService,
    protected readonly wishlistIdService: WishlistIdService
  ) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>
  ): Observable<unknown> | Promise<Observable<unknown>> {
    return from(this.proactiveRefresh(context)).pipe(
      switchMap(() => next.handle() as unknown as Observable<unknown>),
      catchError((error) => {
        if (isSignedOut(error)) {
          return throwError(() => error)
        }
        if (error instanceof CustomerGoneError) {
          return from(this.signOutGoneCustomer(context))
        }
        if (this.isUnauthorizedError(error)) {
          return this.handleUnauthorizedError(context, error, next)
        }
        return throwError(() => error)
      })
    ) as unknown as Observable<unknown>
  }

  protected async proactiveRefresh(context?: ExecutionContext): Promise<void> {
    const accessToken = await this.tokenStorageService.getAccessToken()

    if (!accessToken) {
      const refreshToken = await this.tokenStorageService.getRefreshToken()

      if (refreshToken) {
        // Preserve auth status before refreshing
        const authStatus = await this.tokenStorageService.getAuthStatus()
        const isAuthenticated = authStatus === true
        try {
          const { refreshTokenService } =
            this.dataSourceFactory.getAuthServices()
          const newTokens = await refreshTokenService.refreshToken({
            refreshToken,
          })

          await this.tokenStorageService.setAccessToken(
            newTokens.accessToken,
            newTokens.expiresIn,
            isAuthenticated ?? false // Default to false if status unknown
          )

          if (
            newTokens.refreshToken &&
            typeof newTokens.refreshToken === 'string' &&
            newTokens.refreshToken.trim() !== ''
          ) {
            await this.tokenStorageService.setRefreshToken(
              newTokens.refreshToken
            )
          }
          this.authLogger.log({
            action: 'token_refresh',
            outcome: 'success',
            ...(context &&
              authLogContextFromRequest(context.switchToHttp().getRequest())),
          })
        } catch (err) {
          this.authLogger.log({
            action: 'token_refresh',
            outcome: 'failure',
            reason: 'token_expired',
            ...(context &&
              authLogContextFromRequest(context.switchToHttp().getRequest())),
          })
          throw err
        }
        if (isAuthenticated) {
          await this.checkCustomer(context)
        }
      }
    }
  }

  protected handleUnauthorizedError(
    context: ExecutionContext,
    error: unknown,
    next: CallHandler<unknown>
  ): Observable<unknown> {
    const request = context.switchToHttp().getRequest()

    return from(
      (async () => {
        const refreshToken = await this.tokenStorageService.getRefreshToken()

        if (request[this.REFRESH_ATTEMPTED_KEY] || !refreshToken) {
          if (await this.isSignedIn()) {
            await this.endSignedInSession()
            throw signedOut()
          }
          await this.tokenStorageService.clearTokens()
          await this.cartIdService.deleteAllCartIds()
          throw new UnauthorizedException('Authentication failed')
        }

        request[this.REFRESH_ATTEMPTED_KEY] = true

        // Preserve auth status before refreshing
        const authStatus = await this.tokenStorageService.getAuthStatus()
        const isAuthenticated = authStatus === true

        const { refreshTokenService } = this.dataSourceFactory.getAuthServices()
        const newTokens = await refreshTokenService.refreshToken({
          refreshToken,
        })

        await this.tokenStorageService.setAccessToken(
          newTokens.accessToken,
          newTokens.expiresIn,
          isAuthenticated ?? false // Default to false if status unknown
        )

        if (
          newTokens.refreshToken &&
          typeof newTokens.refreshToken === 'string' &&
          newTokens.refreshToken.trim() !== ''
        ) {
          await this.tokenStorageService.setRefreshToken(newTokens.refreshToken)
        }

        return isAuthenticated
      })()
    ).pipe(
      tap(() => {
        this.authLogger.log({
          action: 'token_refresh',
          outcome: 'success',
          ...authLogContextFromRequest(request),
        })
      }),
      switchMap((isAuthenticated) =>
        from(isAuthenticated ? this.checkCustomer(context) : Promise.resolve())
      ),
      switchMap(() => next.handle() as unknown as Observable<unknown>),
      catchError((refreshError) => {
        if (isSignedOut(refreshError)) {
          return throwError(() => refreshError)
        }
        if (refreshError instanceof CustomerGoneError) {
          return from(this.signOutGoneCustomer(context, true))
        }
        if (this.isUnauthorizedError(refreshError)) {
          this.authLogger.log({
            action: 'token_refresh',
            outcome: 'failure',
            reason: 'invalid_token',
            ...authLogContextFromRequest(request),
          })
          return from(
            (async () => {
              if (await this.isSignedIn()) {
                await this.endSignedInSession()
                throw signedOut()
              }
              await this.tokenStorageService.clearTokens()
              throw new UnauthorizedException('Authentication failed')
            })()
          )
        }
        return throwError(() => refreshError)
      })
    )
  }

  protected isUnauthorizedError(error: unknown): boolean {
    if (error instanceof UnauthorizedException) {
      return true
    }

    return !!(
      error &&
      typeof error === 'object' &&
      'statusCode' in error &&
      (error as { statusCode: number }).statusCode === 401
    )
  }

  private async isSignedIn(): Promise<boolean> {
    return (await this.tokenStorageService.getAuthStatus()) === true
  }

  /** A signed-in session ends: its tokens and linked customer, this data source's cart ids, the signed-in wishlist. */
  private async endSignedInSession(): Promise<void> {
    await this.tokenStorageService.clearTokens()
    await this.cartIdService.deleteAllCartIds()
    await this.wishlistIdService.deleteLoggedInWishlistId()
  }

  /** The refresh check: a signed-in customer the platform removed is signed out; any other answer keeps the refresh. */
  private async checkCustomer(context?: ExecutionContext): Promise<void> {
    try {
      await this.dataSourceFactory
        .getServices()
        .customerService.getCurrentCustomer()
    } catch (error) {
      if (error instanceof CustomerGoneError) {
        await this.signOutGoneCustomer(context, true)
      }
    }
  }

  /** The customer is gone: their sign-in ends at the auth integration, this session with the signed-out 401. */
  private async signOutGoneCustomer(
    context: ExecutionContext | undefined,
    justRefreshed = false
  ): Promise<never> {
    await this.endSignIn(justRefreshed)
    await this.endSignedInSession()
    this.authLogger.log({
      action: 'logout',
      outcome: 'success',
      metadata: { reason: 'customer_gone' },
      ...(context &&
        authLogContextFromRequest(context.switchToHttp().getRequest())),
    })
    throw signedOut()
  }

  /** Once per identity: a refused refresh means another device's request ended the sign-in already. */
  private async endSignIn(justRefreshed: boolean): Promise<void> {
    try {
      const { refreshTokenService, endSignInService, logoutService } =
        this.dataSourceFactory.getAuthServices()
      const session: LogoutRequest = await this.tokenStorageService.getTokens()
      const refreshToken = session.refreshToken
      let checkToken: string | undefined
      if (!justRefreshed && refreshToken) {
        // any other failure leaves it unclear: the sign-in is ended with the tokens at hand
        const live = await refreshTokenService
          .refreshToken({ refreshToken })
          .catch((error: unknown) =>
            this.isUnauthorizedError(error) ? null : undefined
          )
        if (live === null) {
          return
        }
        if (live) {
          // the session's own access token while it lives: a provider that revokes only what it is given ends that one
          session.accessToken ??= live.accessToken
          session.refreshToken = live.refreshToken || refreshToken
          checkToken = live.accessToken
        }
      }
      await endSignInService.endSignIn(session)
      // nothing stores the refresh check's own access token: it is revoked as well
      if (checkToken && checkToken !== session.accessToken) {
        await logoutService.logout({ accessToken: checkToken })
      }
    } catch (error) {
      this.logger.warn(
        { err: error },
        'Ending the sign-in of a customer the platform removed failed'
      )
    }
  }
}
