import type { Port } from '@core/integration-kit'
import { Injectable } from '@nestjs/common'
import { CommercetoolsAuthServiceProvider } from './interfaces'
import {
  CommercetoolsLoginService,
  CommercetoolsRegisterService,
  CommercetoolsLogoutService,
  CommercetoolsRefreshTokenService,
  CommercetoolsAnonymousSessionService,
  CommercetoolsConfirmEmailService,
  CommercetoolsGenerateEmailTokenService,
  CommercetoolsGeneratePasswordTokenService,
  CommercetoolsResetPasswordService,
  CommercetoolsEndSignInService,
} from './services'

@Injectable()
export class CommercetoolsAuthServiceProviderImpl
  implements CommercetoolsAuthServiceProvider, Port<'auth'>
{
  constructor(
    private readonly loginService: CommercetoolsLoginService,
    private readonly registerService: CommercetoolsRegisterService,
    private readonly logoutService: CommercetoolsLogoutService,
    private readonly refreshTokenService: CommercetoolsRefreshTokenService,
    private readonly anonymousSessionService: CommercetoolsAnonymousSessionService,
    private readonly confirmEmailService: CommercetoolsConfirmEmailService,
    private readonly generateEmailTokenService: CommercetoolsGenerateEmailTokenService,
    private readonly generatePasswordTokenService: CommercetoolsGeneratePasswordTokenService,
    private readonly resetPasswordService: CommercetoolsResetPasswordService,
    private readonly endSignInService: CommercetoolsEndSignInService
  ) {}

  getAuthServices() {
    return {
      loginService: this.loginService,
      registerService: this.registerService,
      logoutService: this.logoutService,
      refreshTokenService: this.refreshTokenService,
      anonymousSessionService: this.anonymousSessionService,
      confirmEmailService: this.confirmEmailService,
      generateEmailTokenService: this.generateEmailTokenService,
      forgotPasswordService: this.generatePasswordTokenService,
      resetPasswordService: this.resetPasswordService,
      endSignInService: this.endSignInService,
    }
  }
}
