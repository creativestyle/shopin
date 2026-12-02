import { Inject, Injectable, Scope } from '@nestjs/common'
import type { TokenProvider as TokenProviderContract } from '@core/contracts/core/request-providers'
import { TokenStorageService } from './token-storage.service'
import { PLATFORM_SIGN_IN } from '../../shop/shop'

@Injectable({
  scope: Scope.REQUEST,
})
export class TokenProvider implements TokenProviderContract {
  constructor(
    private readonly tokenStorageService: TokenStorageService,
    // A plain value per request, not the factory: commerce services depend on this provider, so it must not
    // depend on their ports
    @Inject(PLATFORM_SIGN_IN) private readonly platformSignIn: boolean
  ) {}

  /** The commerce session token: only a platform's own sign-in has one; an outside provider's tokens never reach commerce. */
  async getAccessToken(): Promise<string | undefined> {
    return this.platformSignIn
      ? await this.tokenStorageService.getAccessToken()
      : undefined
  }

  async getAuthStatus(): Promise<boolean | undefined> {
    return await this.tokenStorageService.getAuthStatus()
  }
}
