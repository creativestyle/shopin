import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { OUTSIDE_SIGN_IN_TOKEN } from '@config/constants'
import { CUSTOMER_TOKEN_SCOPES } from '@integrations/commercetools-core'
import { cartFields } from './cart-fields'

/** A scope the API client needs; a list is any one of them. Scopes count literally: commercetools advises against
 * relying on one implying another. */
type Need = string | readonly string[]

/** Every commercetools shop: the client hands these to customer and guest tokens, and uses these for its own calls. */
const ALWAYS: readonly Need[] = [
  ...CUSTOMER_TOKEN_SCOPES,
  'create_anonymous_token',
  'view_categories',
  'view_products',
  'view_stores',
  'view_project_settings',
  'manage_customers',
  'view_customers',
  // a paid cart's order and the payment that paid it, when the provider confirms it, with no shopper session
  'manage_orders',
  'manage_payments',
  'view_payments',
]

/** Customers and guests commercetools did not sign in: the project API acts for them (manage_customers: above). */
const OUTSIDE_SIGN_IN: readonly Need[] = [
  'manage_shopping_lists',
  // shipping methods for a cart
  ['view_shipping_methods', 'view_orders'],
]

/** The required scopes a granted scope string lacks (`manage_project` covers them all). */
export function missingScopes(
  granted: string,
  projectKey: string,
  outsideSignIn: boolean
): string[] {
  const scopes = new Set(granted.split(' '))
  if (scopes.has(`manage_project:${projectKey}`)) {
    return []
  }
  return [
    ...ALWAYS,
    ...(outsideSignIn ? OUTSIDE_SIGN_IN : []),
    // The cart Type's id, to tell it from another Type on a cart
    ...(cartFields.writable.length > 0 ? ['view_types'] : []),
  ]
    .map((need) => [need].flat())
    .filter(
      (anyOf) => !anyOf.some((scope) => scopes.has(`${scope}:${projectKey}`))
    )
    .map((anyOf) => anyOf.join(' or '))
}

/** At start: names any scope the API client lacks, before a shopper meets the failure. */
@Injectable()
export class CommercetoolsScopeCheck implements OnModuleInit {
  private readonly logger = new Logger(CommercetoolsScopeCheck.name)

  constructor(
    private readonly config: ConfigService,
    @Inject(OUTSIDE_SIGN_IN_TOKEN) private readonly outsideSignIn: boolean
  ) {}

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
          signal: AbortSignal.timeout(5000),
        }
      )
      if (!response.ok) {
        this.logger.warn(
          `Could not check the commercetools API client's scopes: the token request answered ${response.status} (are the credentials right?)`
        )
        return []
      }
      const { scope = '' } = (await response.json()) as { scope?: string }
      const missing = missingScopes(scope, projectKey, this.outsideSignIn)
      if (missing.length) {
        this.logger.warn(
          `The commercetools API client lacks ${missing.join(', ')} (project ${projectKey}): requests that need them will fail. Add the scopes to the API client (see the commercetools commerce README), or manage_project.`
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
