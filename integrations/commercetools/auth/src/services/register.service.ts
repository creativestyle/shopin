import { Injectable, Inject, ConflictException, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { ACCESS_TOKEN_TOKEN } from '@config/constants'
import type { MyCustomerDraft } from '@commercetools/platform-sdk'
import { COMMERCETOOLS_AUTH_CLIENT } from '../client/client.module'
import type { Client } from '@integrations/commercetools-core'
import {
  createTokenClient,
  isDuplicateEmailError,
} from '@integrations/commercetools-core'
import type {
  RegisterRequest,
  RegisterResult,
} from '@core/contracts/auth/register'
import type { TokenProvider } from '@core/contracts/core/request-providers'
import { OAuthTokenService } from './oauth-token.service'

@Injectable()
export class CommercetoolsRegisterService {
  constructor(
    @Inject(COMMERCETOOLS_AUTH_CLIENT) private readonly client: Client,
    private readonly oauthTokenService: OAuthTokenService,
    private readonly configService: ConfigService,
    @Optional()
    @Inject(ACCESS_TOKEN_TOKEN)
    private readonly accessTokenProvider?: TokenProvider
  ) {}

  async register(registerRequest: RegisterRequest): Promise<RegisterResult> {
    const customerDraft: MyCustomerDraft = {
      email: registerRequest.email,
      password: registerRequest.password,
      firstName: registerRequest.firstName,
      lastName: registerRequest.lastName,
      ...(registerRequest.salutation && {
        salutation: registerRequest.salutation,
      }),
      ...(registerRequest.dateOfBirth && {
        dateOfBirth: registerRequest.dateOfBirth,
      }),
    }

    try {
      const guestToken = await this.getGuestToken()
      if (guestToken) {
        // Signed up with the guest's token: its carts and shopping lists become the account's, and the token ends
        await createTokenClient({
          accessToken: guestToken,
          apiUrl: this.configService.getOrThrow<string>(
            'COMMERCETOOLS_API_URL'
          ),
          projectKey: this.oauthTokenService.getProjectKey(),
        })
          .me()
          .signup()
          .post({ body: customerDraft })
          .execute()
        return { success: true, guestTakenOver: true }
      }
      // No live guest token (none, or expired): nothing is handed over, the guest keeps its session
      await this.client.customers().post({ body: customerDraft }).execute()
      return { success: true }
    } catch (error: unknown) {
      if (isDuplicateEmailError(error)) {
        throw new ConflictException('Email is already in use')
      }
      throw error
    }
  }

  /** The session's token while it is a guest's; a signed-in customer's hands nothing over. */
  private async getGuestToken(): Promise<string | undefined> {
    if (!this.accessTokenProvider) {
      return undefined
    }
    if ((await this.accessTokenProvider.getAuthStatus()) === true) {
      return undefined
    }
    return this.accessTokenProvider.getAccessToken()
  }
}
