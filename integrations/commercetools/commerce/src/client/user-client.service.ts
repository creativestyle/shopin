import { Injectable, Scope, Inject, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { ACCESS_TOKEN_TOKEN, COMMERCE_SESSION_TOKEN } from '@config/constants'
import type {
  CommerceSession,
  TokenProvider,
} from '@core/contracts/core/request-providers'
import {
  createTokenClient,
  ServerClientService,
  type Client,
} from '@integrations/commercetools-core'
import { ownerScopedClient } from './owner-scoped-client'

@Injectable({ scope: Scope.REQUEST })
export class UserClientService {
  private clientInstance: Client | null = null
  private cachedAccessToken: string | undefined = undefined

  constructor(
    private readonly configService: ConfigService,
    @Inject(ACCESS_TOKEN_TOKEN)
    private readonly accessTokenProvider: TokenProvider,
    private readonly serverClientService: ServerClientService,
    @Optional()
    @Inject(COMMERCE_SESSION_TOKEN)
    private readonly commerceSession?: CommerceSession
  ) {}

  async getClient(): Promise<Client> {
    // Signed in elsewhere than commercetools (or that sign-in's guest): the project API, for the session's owner
    const owner = await this.commerceSession?.getOwner()
    if (owner) {
      return ownerScopedClient(this.serverClientService.getClient(), owner)
    }

    const currentAccessToken = await this.accessTokenProvider.getAccessToken()

    // Recreate client if token changed or client doesn't exist
    if (!this.clientInstance || this.cachedAccessToken !== currentAccessToken) {
      const projectKey = this.configService.getOrThrow<string>(
        'COMMERCETOOLS_PROJECT_KEY'
      )
      const apiUrl = this.configService.getOrThrow<string>(
        'COMMERCETOOLS_API_URL'
      )

      this.clientInstance = createTokenClient({
        accessToken: currentAccessToken,
        apiUrl,
        projectKey,
      })
      this.cachedAccessToken = currentAccessToken
    }

    return this.clientInstance
  }
}
