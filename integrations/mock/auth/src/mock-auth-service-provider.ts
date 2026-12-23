import { Injectable } from '@nestjs/common'
import type { AllAuthServices } from '@core/contracts/core/data-source-interfaces'
import type { Port } from '@core/integration-kit'
import {
  MockAnonymousSessionService,
  MockConfirmEmailService,
  MockEndSignInService,
  MockForgotPasswordService,
  MockGenerateEmailTokenService,
  MockLoginService,
  MockLogoutService,
  MockRefreshTokenService,
  MockRegisterService,
  MockResetPasswordService,
} from './services/auth'

@Injectable()
export class MockAuthServiceProviderImpl implements Port<'auth'> {
  constructor(
    private readonly anonymousSessionService: MockAnonymousSessionService,
    private readonly loginService: MockLoginService,
    private readonly registerService: MockRegisterService,
    private readonly logoutService: MockLogoutService,
    private readonly refreshTokenService: MockRefreshTokenService,
    private readonly generateEmailTokenService: MockGenerateEmailTokenService,
    private readonly confirmEmailService: MockConfirmEmailService,
    private readonly forgotPasswordService: MockForgotPasswordService,
    private readonly resetPasswordService: MockResetPasswordService,
    private readonly endSignInService: MockEndSignInService
  ) {}

  getAuthServices(): AllAuthServices {
    return {
      anonymousSessionService: this.anonymousSessionService,
      loginService: this.loginService,
      registerService: this.registerService,
      logoutService: this.logoutService,
      refreshTokenService: this.refreshTokenService,
      generateEmailTokenService: this.generateEmailTokenService,
      confirmEmailService: this.confirmEmailService,
      forgotPasswordService: this.forgotPasswordService,
      resetPasswordService: this.resetPasswordService,
      endSignInService: this.endSignInService,
    }
  }
}
