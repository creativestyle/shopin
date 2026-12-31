import { Injectable } from '@nestjs/common'
import type { LogoutRequest } from '@core/contracts/auth/logout'
import { OAuthTokenService } from './oauth-token.service'

@Injectable()
export class CommercetoolsLogoutService {
  constructor(private readonly oauthTokenService: OAuthTokenService) {}

  /** Revokes both tokens; when one fails the other is still revoked, then it throws. */
  async logout({ accessToken, refreshToken }: LogoutRequest): Promise<void> {
    const results = await Promise.allSettled([
      accessToken &&
        this.oauthTokenService.revokeToken(accessToken, 'access_token'),
      refreshToken &&
        this.oauthTokenService.revokeToken(refreshToken, 'refresh_token'),
    ])
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) {
      throw failed.reason
    }
  }
}
