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
import {
  createTokenClient,
  ServerClientService,
} from '@integrations/commercetools-core'

@Injectable()
export class CommercetoolsLoginService {
  constructor(
    private readonly oauthTokenService: OAuthTokenService,
    private readonly errorMatcher: CommercetoolsErrorMatcher,
    private readonly configService: ConfigService,
    private readonly serverClientService: ServerClientService,
    @Optional()
    @Inject(ACCESS_TOKEN_TOKEN)
    private readonly accessTokenProvider?: TokenProvider
  ) {}

  async login(loginRequest: LoginRequest): Promise<SignInResult & TokenFields> {
    try {
      await this.checkEmailVerification(loginRequest.email)

      const projectKey = this.oauthTokenService.getProjectKey()
      await this.mergeAnonymousCart(loginRequest, projectKey)

      const tokenData = await this.requestOAuthTokens(loginRequest, projectKey)
      // The customer the password grant signed in, read with their own token: no second lookup that can miss
      const { body: customer } = await createTokenClient({
        accessToken: tokenData.accessToken,
        apiUrl: this.configService.getOrThrow<string>('COMMERCETOOLS_API_URL'),
        projectKey,
      })
        .me()
        .get()
        .execute()

      return {
        success: true,
        accessToken: tokenData.accessToken,
        refreshToken: tokenData.refreshToken,
        expiresIn: tokenData.expiresIn,
        identity: {
          provider: 'commercetools',
          subject: customer.id,
          email: customer.email,
          emailVerified: customer.isEmailVerified !== false,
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

  private async findCustomer(email: string) {
    const customersResponse = await this.serverClientService
      .getClient()
      .customers()
      .get({
        queryArgs: {
          // JSON quoting escapes quotes and backslashes in the predicate's string literal
          where: `email=${JSON.stringify(email)}`,
          limit: 1,
        },
      })
      .execute()
    return customersResponse.body.results?.[0]
  }

  /**
   * Checks if the customer's email is verified before allowing login.
   * Only blocks login if isEmailVerified is explicitly false (not undefined/null).
   */
  private async checkEmailVerification(email: string): Promise<void> {
    try {
      const customer = await this.findCustomer(email)
      if (customer) {
        // Explicitly check for false - undefined/null means verification status is unknown, allow login
        if (customer.isEmailVerified === false) {
          throw new ForbiddenException(
            'Please verify your email address before logging in'
          )
        }
      }
    } catch (error) {
      // If email is not verified, re-throw the error to be handled by outer catch
      if (error instanceof ForbiddenException) {
        throw error
      }
      // For other errors (like customer not found or network issues), allow login to proceed
      // Customer fetch might fail for various reasons, don't block login in those cases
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
