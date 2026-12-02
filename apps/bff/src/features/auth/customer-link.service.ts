import { ForbiddenException, Injectable, Logger } from '@nestjs/common'
import type { SignInResult } from '@core/contracts/auth/identity'
import { DataSourceFactory } from '../../data-source/data-source.factory'

/**
 * The commerce customer for a sign-in. A platform's own sign-in (its auth descriptor requires the active commerce)
 * hands its customer over; any other sign-in is linked by its identity: external id, else verified email, else a
 * new customer. An unverified email is refused.
 */
@Injectable()
export class CustomerLinkService {
  private readonly logger = new Logger(CustomerLinkService.name)

  constructor(private readonly dataSourceFactory: DataSourceFactory) {}

  async customerFor({ identity, handover }: SignInResult): Promise<string> {
    if (handover) {
      if (this.dataSourceFactory.isPlatformSignIn()) {
        return handover.customerId
      }
      this.logger.warn(
        `Ignored a commerce session from ${identity.provider} sign-in: only the commerce platform's own sign-in may hand one over`
      )
    }
    if (!identity.emailVerified) {
      throw new ForbiddenException(
        'Please verify your email address before logging in'
      )
    }
    const { customerLinkService } = this.dataSourceFactory.getServices()
    const externalId = `${identity.provider}|${identity.subject}`

    const linked = await customerLinkService.findByExternalId(externalId)
    if (linked) {
      return linked.id
    }
    const byEmail = await customerLinkService.findByEmail(identity.email)
    if (byEmail) {
      // The provider verified the address, not that this account belongs to its holder
      if (!byEmail.emailVerified) {
        throw new ForbiddenException(
          'The account with this email address has not verified it'
        )
      }
      await customerLinkService.attachExternalId(byEmail.id, externalId)
      return byEmail.id
    }
    try {
      return (await customerLinkService.create(identity, externalId)).id
    } catch (error) {
      // Two first sign-ins at once: the other one may have created the customer meanwhile
      const created = await customerLinkService.findByExternalId(externalId)
      if (created) {
        return created.id
      }
      throw error
    }
  }
}
