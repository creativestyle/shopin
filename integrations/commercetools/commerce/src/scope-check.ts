import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

/** What the project API needs to serve customers signed in elsewhere than commercetools (an outside provider). */
export const REQUIRED_SCOPES = [
  'manage_customers',
  'manage_orders',
  'manage_shopping_lists',
  'manage_payments',
] as const

/** The required scopes a granted scope string lacks (`manage_project` covers them all). */
export function missingScopes(granted: string, projectKey: string): string[] {
  const scopes = new Set(granted.split(' '))
  if (scopes.has(`manage_project:${projectKey}`)) {
    return []
  }
  return REQUIRED_SCOPES.filter(
    (scope) => !scopes.has(`${scope}:${projectKey}`)
  )
}

/** At start: names any scope the API client lacks, before a shopper meets the failure. */
@Injectable()
export class CommercetoolsScopeCheck implements OnModuleInit {
  private readonly logger = new Logger(CommercetoolsScopeCheck.name)

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(fetchToken: typeof fetch = fetch): Promise<string[]> {
    const projectKey = this.config.getOrThrow<string>(
      'COMMERCETOOLS_PROJECT_KEY'
    )
    try {
      const credentials = Buffer.from(
        `${this.config.getOrThrow<string>('COMMERCETOOLS_CLIENT_ID')}:${this.config.getOrThrow<string>('COMMERCETOOLS_CLIENT_SECRET')}`
      ).toString('base64')
      const response = await fetchToken(
        `${this.config.getOrThrow<string>('COMMERCETOOLS_AUTH_URL')}/oauth/token`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: 'grant_type=client_credentials',
        }
      )
      const { scope = '' } = (await response.json()) as { scope?: string }
      const missing = missingScopes(scope, projectKey)
      if (missing.length) {
        this.logger.warn(
          `The commercetools API client lacks ${missing.join(', ')} (project ${projectKey}): customers signed in with an outside identity provider cannot be served. Add the scopes, or manage_project.`
        )
      }
      return missing
    } catch (error) {
      this.logger.warn(
        `Could not check the commercetools API client's scopes: ${error instanceof Error ? error.message : String(error)}`
      )
      return []
    }
  }
}
