import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  Inject,
  Optional,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { ACCESS_TOKEN_TOKEN } from '@config/constants'
import type { LoginRequest, TokenFields } from '@core/contracts/auth/login'
import type { SignInResult } from '@core/contracts/auth/identity'
import { createCustomerScope } from '../scopes'
import { CommercetoolsErrorMatcher } from '../utils/commercetools-error-matcher'
import { OAuthTokenService } from './oauth-token.service'
import type { TokenProvider } from '@core/contracts/core/request-providers'
import { createTokenClient } from '@integrations/commercetools-core'

@Injectable()
export class CommercetoolsLoginService {
  constructor(
    private readonly oauthTokenService: OAuthTokenService,
    private readonly errorMatcher: CommercetoolsErrorMatcher,
    private readonly configService: ConfigService,
    @Optional()
    @Inject(ACCESS_TOKEN_TOKEN)
    private readonly accessTokenProvider?: TokenProvider
  ) {}

  async login(loginRequest: LoginRequest): Promise<SignInResult & TokenFields> {
    try {
      const projectKey = this.oauthTokenService.getProjectKey()
      const tokenData = await this.requestOAuthTokens(loginRequest, projectKey)
      // The customer the password grant signed in, read with their own token: no e-mail lookup, which could
      // miss on letter case
      const { body: customer } = await createTokenClient({
        accessToken: tokenData.accessToken,
        apiUrl: this.configService.getOrThrow<string>('COMMERCETOOLS_API_URL'),
        projectKey,
      })
        .me()
        .get()
        .execute()
      // Refused before the guest cart is taken over
      if (customer.isEmailVerified === false) {
        throw new ForbiddenException(
          'Please verify your email address before logging in'
        )
      }
      await this.mergeAnonymousCart(loginRequest, projectKey)

      return {
        success: true,
        accessToken: tokenData.accessToken,
        refreshToken: tokenData.refreshToken,
        expiresIn: tokenData.expiresIn,
        identity: {
          provider: 'commercetools',
          subject: customer.id,
          email: customer.email,
          emailVerified: true, // an unverified e-mail was refused above
          firstName: customer.firstName,
          lastName: customer.lastName,
        },
        // commercetools' own sign-in: the guest session was taken over (mergeAnonymousCart)
        handover: { customerId: customer.id },
      }
    } catch (error: unknown) {
      if (this.errorMatcher.isInvalidCredentialsError(error)) {
        throw new UnauthorizedException('Invalid email or password')
      }
      throw error
    }
  }

  /**
   * Merges anonymous cart with customer cart if anonymous session exists.
   */
  private async mergeAnonymousCart(
    loginRequest: LoginRequest,
    projectKey: string
  ): Promise<void> {
    const anonymousSessionToken = this.accessTokenProvider
      ? await this.accessTokenProvider.getAccessToken()
      : undefined

    if (!anonymousSessionToken) {
      return
    }

    const apiUrl = this.configService.getOrThrow<string>(
      'COMMERCETOOLS_API_URL'
    )

    const apiClient = createTokenClient({
      accessToken: anonymousSessionToken,
      apiUrl,
      projectKey,
    })

    await apiClient
      .me()
      .login()
      .post({
        body: {
          email: loginRequest.email,
          password: loginRequest.password,
          // the project's guest-cart rule (`mergeGuestCart` in @core/integration-kit): a shared line keeps the higher quantity
          activeCartSignInMode: 'MergeWithExistingCustomerCart',
        },
      })
      .execute()
  }

  /**
   * Requests OAuth tokens via password flow.
   */
  private async requestOAuthTokens(
    loginRequest: LoginRequest,
    projectKey: string
  ) {
    return await this.oauthTokenService.requestToken({
      grantType: 'password',
      endpoint: `oauth/${projectKey}/customers/token`,
      formData: {
        username: loginRequest.email,
        password: loginRequest.password,
        scope: createCustomerScope(projectKey),
      },
    })
  }
}
