import { Injectable, UnauthorizedException } from '@nestjs/common'
import { PinoLogger } from 'nestjs-pino'
import {
  RefreshTokenRequestSchema,
  type RefreshTokenRequest,
  type RefreshTokenResponse,
} from '@core/contracts/auth/refresh-token'
import { CommercetoolsErrorMatcher } from '../utils/commercetools-error-matcher'
import { OAuthTokenService } from './oauth-token.service'

@Injectable()
export class CommercetoolsRefreshTokenService {
  constructor(
    private readonly oauthTokenService: OAuthTokenService,
    private readonly logger: PinoLogger,
    private readonly errorMatcher: CommercetoolsErrorMatcher
  ) {
    this.logger.setContext(CommercetoolsRefreshTokenService.name)
  }

  async refreshToken(
    refreshTokenRequest: RefreshTokenRequest
  ): Promise<RefreshTokenResponse> {
    const validationResult =
      RefreshTokenRequestSchema.safeParse(refreshTokenRequest)

    if (!validationResult.success) {
      const firstError = validationResult.error.issues[0]
      throw new UnauthorizedException(
        firstError?.message || 'No refresh token available'
      )
    }

    const { refreshToken } = validationResult.data

    const tokenData = await this.oauthTokenService
      .requestToken({
        grantType: 'refresh_token',
        formData: {
          refresh_token: refreshToken,
        },
      })
      .catch((error: unknown) => {
        // A refused grant (expired, revoked, or the customer deleted) ends the session; it is no server error
        if (this.errorMatcher.isInvalidCredentialsError(error)) {
          throw new UnauthorizedException('Invalid refresh token')
        }
        throw error
      })

    return {
      accessToken: tokenData.accessToken,
      refreshToken: tokenData.refreshToken,
      expiresIn: tokenData.expiresIn,
    }
  }
}
