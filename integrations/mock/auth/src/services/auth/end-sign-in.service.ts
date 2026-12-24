import { Injectable } from '@nestjs/common'
import type { LogoutRequest } from '@core/contracts/auth/logout'
import { endCustomerSessions } from '@integrations/mock-core'

@Injectable()
export class MockEndSignInService {
  /** Every session of the customer the tokens belong to ends, on every device. */
  async endSignIn(session: LogoutRequest): Promise<void> {
    endCustomerSessions(session.accessToken, session.refreshToken)
  }
}
