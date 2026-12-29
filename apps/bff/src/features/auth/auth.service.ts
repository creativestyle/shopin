import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import type { LoginRequest, LoginResponse } from '@core/contracts/auth/login'
import {
  isUnverifiedStandIn,
  type SignInResult,
} from '@core/contracts/auth/identity'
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
  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly tokenStorageService: TokenStorageService,
    private readonly cartIdService: CartIdService,
    private readonly wishlistIdService: WishlistIdService,
    private readonly customerLinkService: CustomerLinkService
  ) {}

  async login(loginRequest: LoginRequest): Promise<LoginResponse> {
    const { loginService } = this.dataSourceFactory.getAuthServices()
    return this.signIn(await loginService.login(loginRequest))
  }

  /** Where to send the shopper to sign in with a declared social provider. */
  async startSocialSignIn(request: {
    provider: string
    redirectUri: string
    state: string
  }): Promise<{ url: string; verifier?: string }> {
    return this.socialSignInService(request.provider).start(request)
  }

  /** The provider's answer, signed in like a password sign-in; its identity linked by the social rule. */
  async completeSocialSignIn(request: {
    provider: string
    redirectUri: string
    params: Record<string, string>
    verifier?: string
  }): Promise<LoginResponse> {
    const result = await this.socialSignInService(request.provider).complete(
      request,
      (identity) => this.customerLinkService.customerFor({ identity }, true)
    )
    return this.signIn(result, true)
  }

  private socialSignInService(provider: string) {
    const service = this.dataSourceFactory.getAuthServices().socialSignInService
    if (!service?.providers.some(({ id }) => id === provider)) {
      throw new NotFoundException('No such social provider')
    }
    return service
  }

  private async signIn(
    signInResult: SignInResult,
    social = false
  ): Promise<LoginResponse> {
    // A sign-in that did not succeed links, adopts and stores nothing
    if (!signInResult.success) {
      return { success: false, statusCode: signInResult.statusCode }
    }
    const { accessToken, refreshToken, expiresIn } = signInResult
    // A success without the tokens to keep would sign nobody in: the provider failed, before anything is linked
    if (!accessToken || !refreshToken || !expiresIn) {
      return { success: false, statusCode: 502 }
    }
    const customerId = await this.customerLinkService.customerFor(
      signInResult,
      social
    )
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
      success: signInResult.success,
      statusCode: signInResult.statusCode,
    }
  }

  async register(registerRequest: RegisterRequest): Promise<RegisterResponse> {
    // Stand-in addresses belong to social sign-ins: nobody signs up with one
    if (isUnverifiedStandIn(registerRequest.email)) {
      throw new BadRequestException('This email address cannot be used')
    }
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

  async logout(): Promise<void> {
    // A sign-in whose platform rejected the credentials cannot end its session there; the shop's own still ends
    if (this.dataSourceFactory.isAvailable('auth')) {
      const { logoutService } = this.dataSourceFactory.getAuthServices()
      const tokens = await this.tokenStorageService.getTokens()
      const logoutRequest: LogoutRequest = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      }
      await logoutService.logout(logoutRequest)
    }

    // Sign-out ends the session of every data source, not only the current one
    this.tokenStorageService.clearAllTokens()
    await this.cartIdService.deleteCartIdsOfAllDataSources()

    // Delete all wishlist ID cookies
    await this.wishlistIdService.deleteAllWishlistIds()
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
    if (!isUnverifiedStandIn(forgotPasswordRequest.email)) {
      const { forgotPasswordService } = this.dataSourceFactory.getAuthServices()
      await forgotPasswordService.forgotPassword(forgotPasswordRequest)
    }
    // Same answer for every address, so it never tells which ones have an account
    return { success: true }
  }

  async resetPassword(
    resetPasswordRequest: ResetPasswordRequest
  ): Promise<ResetPasswordResponse> {
    const { resetPasswordService } = this.dataSourceFactory.getAuthServices()
    return await resetPasswordService.resetPassword(resetPasswordRequest)
  }

  async resendVerificationEmail(
    request: ResendVerificationEmailRequest
  ): Promise<ResendVerificationEmailResponse> {
    if (isUnverifiedStandIn(request.email)) {
      return { success: true }
    }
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
