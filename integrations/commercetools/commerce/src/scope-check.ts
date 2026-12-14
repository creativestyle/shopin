import { Inject, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { OUTSIDE_SIGN_IN_TOKEN } from '@config/constants'
import type { CredentialsCheck } from '@core/integration-kit'
import {
  CommercetoolsClientToken,
  lackingScopes,
  shopScopes,
} from '@integrations/commercetools-core'
import { cartFields } from './cart-fields'

/** The required scopes a granted scope string lacks (`manage_project` covers them all). */
export const missingScopes = (
  granted: string,
  projectKey: string,
  outsideSignIn: boolean
): string[] =>
  lackingScopes(
    granted,
    projectKey,
    shopScopes(outsideSignIn, cartFields.writable.length > 0)
  )

/**
 * Commerce's check at start: `false` when commercetools rejected the API client; otherwise names any scope it lacks,
 * before a shopper meets the failure.
 */
@Injectable()
export class CommercetoolsCredentialsCheck implements CredentialsCheck {
  private readonly logger = new Logger(CommercetoolsCredentialsCheck.name)

  constructor(
    private readonly config: ConfigService,
    private readonly clientToken: CommercetoolsClientToken,
    @Inject(OUTSIDE_SIGN_IN_TOKEN) private readonly outsideSignIn: boolean
  ) {}

  async check(): Promise<boolean> {
    const token = await this.clientToken.get()
    if (token === 'rejected') {
      return false
    }
    const projectKey = this.config.getOrThrow<string>(
      'COMMERCETOOLS_PROJECT_KEY'
    )
    const missing = token
      ? missingScopes(token.scope, projectKey, this.outsideSignIn)
      : []
    if (missing.length) {
      this.logger.warn(
        `The commercetools API client lacks ${missing.join(', ')} (project ${projectKey}): requests that need them will fail. Add the scopes to the API client (see the commercetools commerce README), or manage_project.`
      )
    }
    return true
  }
}
