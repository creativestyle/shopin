import { Injectable } from '@nestjs/common'
import type { AllAuthServices } from '@core/contracts/core/data-source-interfaces'
import type { Port } from '@core/integration-kit'
import {
  MockAnonymousSessionService,
  MockConfirmEmailService,
  MockForgotPasswordService,
  MockGenerateEmailTokenService,
  MockLoginService,
  MockLogoutService,
  MockRefreshTokenService,
  MockRegisterService,
  MockResetPasswordService,
} from './services/auth'
import { MockSocialSignInService } from './social/social-sign-in.service'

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
    private readonly socialSignInService: MockSocialSignInService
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
      socialSignInService: this.socialSignInService,
    }
  }
}
