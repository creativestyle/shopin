import { Injectable } from '@nestjs/common'
import type { LogoutRequest } from '@core/contracts/auth/logout'
import { CommercetoolsLogoutService } from './logout.service'

/** Revokes the tokens it is given: commercetools has no call that ends a customer's other tokens. */
@Injectable()
export class CommercetoolsEndSignInService {
  constructor(private readonly logoutService: CommercetoolsLogoutService) {}

  async endSignIn(session: LogoutRequest): Promise<void> {
    await this.logoutService.logout(session)
  }
}
