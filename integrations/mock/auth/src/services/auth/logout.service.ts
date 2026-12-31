import { Injectable } from '@nestjs/common'
import type { LogoutRequest } from '@core/contracts/auth/logout'
import {
  endSession,
  getSessionId,
  getSessionIdByRefreshToken,
  revokeTokens,
} from '@integrations/mock-core'

@Injectable()
export class MockLogoutService {
  async logout(logoutRequest: LogoutRequest): Promise<void> {
    // Ends the whole session, also the tokens a copied cookie got by refreshing
    const sessionId =
      getSessionId(logoutRequest.accessToken) ??
      getSessionIdByRefreshToken(logoutRequest.refreshToken)
    if (sessionId) {
      endSession(sessionId)
    }
    revokeTokens(logoutRequest.accessToken, logoutRequest.refreshToken)
  }
}
