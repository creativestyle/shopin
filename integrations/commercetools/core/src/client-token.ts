import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { CredentialsCheck } from '@core/integration-kit'

const logger = new Logger('CommercetoolsCredentials')

/**
 * The API client's own token, asked for once at start: its granted scope, `rejected` when commercetools refused the
 * credentials (400 or 401 from the token endpoint), or `undefined` when no answer came (logged as a warning).
 */
export async function requestClientToken(
  config: Pick<ConfigService, 'getOrThrow'>,
  fetchToken: typeof fetch = fetch
): Promise<{ scope: string } | 'rejected' | undefined> {
  try {
    const credentials = Buffer.from(
      `${config.getOrThrow<string>('COMMERCETOOLS_CLIENT_ID')}:${config.getOrThrow<string>('COMMERCETOOLS_CLIENT_SECRET')}`
    ).toString('base64')
    const response = await fetchToken(
      `${config.getOrThrow<string>('COMMERCETOOLS_AUTH_URL')}/oauth/token`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
        // a hanging auth server does not hold up the start
        signal: AbortSignal.timeout(5000),
      }
    )
    if (response.status === 400 || response.status === 401) {
      return 'rejected'
    }
    if (!response.ok) {
      logger.warn(
        `Could not check the commercetools credentials at start: the token request answered ${response.status}`
      )
      return undefined
    }
    const { scope = '' } = (await response.json()) as { scope?: string }
    return { scope }
  } catch (error) {
    logger.warn(
      `Could not check the commercetools credentials at start: ${error instanceof Error ? error.message : String(error)}`
    )
    return undefined
  }
}

/**
 * The API client's token at start, asked for once: commerce and sign-in share this instance (CommercetoolsCoreModule),
 * so they get one answer. As a check: `false` when commercetools rejected the API client.
 */
@Injectable()
export class CommercetoolsClientToken implements CredentialsCheck {
  private token?: ReturnType<typeof requestClientToken>

  constructor(private readonly config: ConfigService) {}

  get(): ReturnType<typeof requestClientToken> {
    return (this.token ??= requestClientToken(this.config))
  }

  async check(): Promise<boolean> {
    return (await this.get()) !== 'rejected'
  }
}
