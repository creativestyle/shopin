import { Injectable, Logger } from '@nestjs/common'
import type { LoginRequest, LoginResponse } from '@core/contracts/auth/login'
import type {
  RegisterRequest,
  RegisterResponse,
} from '@core/contracts/auth/register'
import type { LogoutRequest } from '@core/contracts/auth/logout'
import type {
  ConfirmEmailRequest,
  ConfirmEmailResponse,
} from '@core/contracts/auth/confirm-email'
import type {
  ForgotPasswordRequest,
  ForgotPasswordResponse,
} from '@core/contracts/auth/forgot-password'
import type {
  ResetPasswordRequest,
  ResetPasswordResponse,
} from '@core/contracts/auth/reset-password'
import type {
  ResendVerificationEmailRequest,
  ResendVerificationEmailResponse,
} from '@core/contracts/auth/resend-verification-email'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { TokenStorageService } from '../../common/token-management/token-storage.service'
import { CartIdService } from '../cart-id/cart-id.service'
import { WishlistIdService } from '../wishlist-id/wishlist-id.service'
import { CustomerLinkService } from './customer-link.service'

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name)

  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly tokenStorageService: TokenStorageService,
    private readonly cartIdService: CartIdService,
    private readonly wishlistIdService: WishlistIdService,
    private readonly customerLinkService: CustomerLinkService
  ) {}

  async login(loginRequest: LoginRequest): Promise<LoginResponse> {
    const { loginService } = this.dataSourceFactory.getAuthServices()
    const loginResult = await loginService.login(loginRequest)
    // A sign-in that did not succeed links, adopts and stores nothing
    if (!loginResult.success) {
      return { success: false, statusCode: loginResult.statusCode }
    }
    const { accessToken, refreshToken, expiresIn } = loginResult
    // A success without the tokens to keep would sign nobody in: the provider failed, before anything is linked
    if (!accessToken || !refreshToken || !expiresIn) {
      return { success: false, statusCode: 502 }
    }
    const customerId = await this.customerLinkService.customerFor(loginResult)
    // A sign-in that is not the platform's own: the guest's cart becomes the customer's
    const anonymousId = await this.tokenStorageService.getAnonymousId()
    if (anonymousId && !this.dataSourceFactory.isPlatformSignIn()) {
      await this.dataSourceFactory
        .getServices()
        .customerLinkService.adoptGuest(anonymousId, customerId)
    }

    // Provider tokens go into the encrypted session cookie only (never an ID token)
    await this.tokenStorageService.setTokens(
      { accessToken, refreshToken, expiresIn },
      true // User is authenticated (logged in)
    )
    await this.tokenStorageService.linkCustomer(customerId)

    return {
      success: loginResult.success,
      statusCode: loginResult.statusCode,
    }
  }

  async register(registerRequest: RegisterRequest): Promise<RegisterResponse> {
    const { registerService } = this.dataSourceFactory.getAuthServices()
    const registerResult = await registerService.register(registerRequest)

    // TODO: temporary solution to return email token to frontend, it should send email.
    if (registerResult.success) {
      const { generateEmailTokenService } =
        this.dataSourceFactory.getAuthServices()
      const tokenResult = await generateEmailTokenService.generateEmailToken({
        email: registerRequest.email,
      })
      return { ...registerResult, emailToken: tokenResult.emailToken }
    }

    return registerResult
  }

  /** Always signs the shopper out here; a step that fails elsewhere is logged. */
  async logout(): Promise<void> {
    // A sign-in whose platform rejected the credentials cannot end its session there; the shop's own still ends
    if (this.dataSourceFactory.isAvailable('auth')) {
      await this.warnOnFailure('Revoking the tokens at sign-out', async () => {
        const { logoutService } = this.dataSourceFactory.getAuthServices()
        const tokens = await this.tokenStorageService.getTokens()
        const logoutRequest: LogoutRequest = {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
        }
        await logoutService.logout(logoutRequest)
      })
    }
    // An outside sign-in: commerce refuses a copy of the cookie by the session's id
    const signIn = await this.tokenStorageService.getSignIn()
    if (signIn && !this.dataSourceFactory.isPlatformSignIn()) {
      await this.warnOnFailure('Ending the session at sign-out', () =>
        this.dataSourceFactory
          .getServices()
          .customerLinkService.endSessions(signIn.customerId, signIn.session)
      )
    }

    // Sign-out ends the session of every data source, not only the current one
    this.tokenStorageService.clearAllTokens()
    await this.cartIdService.deleteCartIdsOfAllDataSources()

    // Delete all wishlist ID cookies
    await this.wishlistIdService.deleteAllWishlistIds()
  }

  private async warnOnFailure(
    step: string,
    run: () => Promise<void>
  ): Promise<void> {
    try {
      await run()
    } catch (error) {
      this.logger.warn({ err: error }, `${step} failed`)
    }
  }

  async confirmEmail(
    confirmEmailRequest: ConfirmEmailRequest
  ): Promise<ConfirmEmailResponse> {
    const { confirmEmailService } = this.dataSourceFactory.getAuthServices()
    return await confirmEmailService.confirmEmail(confirmEmailRequest)
  }

  async forgotPassword(
    forgotPasswordRequest: ForgotPasswordRequest
  ): Promise<ForgotPasswordResponse> {
    const { forgotPasswordService } = this.dataSourceFactory.getAuthServices()
    await forgotPasswordService.forgotPassword(forgotPasswordRequest)
    // Same answer for every address, so it never tells which ones have an account
    return { success: true }
  }

  async resetPassword(
    resetPasswordRequest: ResetPasswordRequest
  ): Promise<ResetPasswordResponse> {
    const { resetPasswordService } = this.dataSourceFactory.getAuthServices()
    const { externalId, ...response } =
      await resetPasswordService.resetPassword(resetPasswordRequest)
    // A platform's own sign-in ended the customer's sessions itself. The password is reset either way: a failure here
    // is logged only
    if (
      response.success &&
      externalId &&
      !this.dataSourceFactory.isPlatformSignIn()
    ) {
      await this.warnOnFailure(
        "Ending the customer's sessions after a password reset",
        async () => {
          const { customerLinkService } = this.dataSourceFactory.getServices()
          const customer =
            await customerLinkService.findByExternalId(externalId)
          if (customer) {
            await customerLinkService.endSessions(customer.id)
          }
        }
      )
    }
    return response
  }

  async resendVerificationEmail(
    request: ResendVerificationEmailRequest
  ): Promise<ResendVerificationEmailResponse> {
    const { generateEmailTokenService } =
      this.dataSourceFactory.getAuthServices()
    const result = await generateEmailTokenService.generateEmailToken({
      email: request.email,
    })
    // Always return success to prevent email enumeration.
    // TODO: remove emailToken once email service is configured.
    return { success: true, emailToken: result.emailToken }
  }
}
