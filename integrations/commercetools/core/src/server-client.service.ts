import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createApiBuilderFromCtpClient } from '@commercetools/platform-sdk'
import { ClientBuilder } from '@commercetools/ts-client'
import { COMMERCETOOLS_TIMEOUT_MS, type Client } from './client'

@Injectable()
export class ServerClientService {
  private readonly clientInstance: Client

  constructor(private readonly configService: ConfigService) {
    const clientId = this.configService.getOrThrow<string>(
      'COMMERCETOOLS_CLIENT_ID'
    )
    const clientSecret = this.configService.getOrThrow<string>(
      'COMMERCETOOLS_CLIENT_SECRET'
    )
    const projectKey = this.configService.getOrThrow<string>(
      'COMMERCETOOLS_PROJECT_KEY'
    )
    const apiUrl = this.configService.getOrThrow<string>(
      'COMMERCETOOLS_API_URL'
    )
    const authUrl = this.configService.getOrThrow<string>(
      'COMMERCETOOLS_AUTH_URL'
    )

    const client = new ClientBuilder()
      .withClientCredentialsFlow({
        credentials: {
          clientId,
          clientSecret,
        },
        projectKey,
        host: authUrl,
        // The token flow takes no `timeout` of its own. It would turn an abort into an error without its name, so
        // the timeout goes on as the cause of a plain error, which the client passes through as is
        httpClient: (...[url, init]: Parameters<typeof fetch>) =>
          fetch(url, {
            ...init,
            signal: AbortSignal.timeout(COMMERCETOOLS_TIMEOUT_MS),
          }).catch((error: unknown) => {
            throw (error as Error | null)?.name === 'TimeoutError'
              ? new Error('commercetools token request timed out', {
                  cause: error,
                })
              : error
          }),
      })
      .withHttpMiddleware({
        host: apiUrl,
        timeout: COMMERCETOOLS_TIMEOUT_MS,
      })
      .build()

    this.clientInstance = createApiBuilderFromCtpClient(client).withProjectKey({
      projectKey,
    })
  }

  getClient(): Client {
    return this.clientInstance
  }
}
