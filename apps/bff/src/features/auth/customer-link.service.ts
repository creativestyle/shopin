import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common'
import { createHash } from 'crypto'
import {
  UNVERIFIED_EMAIL_DOMAIN,
  type SignInResult,
} from '@core/contracts/auth/identity'
import { DataSourceFactory } from '../../data-source/data-source.factory'

/** Derived from the external id: two first sign-ins at once collide on it, so the second finds the first's customer. */
const standIn = (externalId: string) =>
  `${createHash('sha256').update(externalId).digest('hex').slice(0, 40)}@${UNVERIFIED_EMAIL_DOMAIN}`

/**
 * The commerce customer for a sign-in. A platform's own sign-in (its auth descriptor requires the active commerce)
 * hands its customer over; any other sign-in is linked by its identity: external id, else the customer with that
 * e-mail when both the provider and the customer verified it, else a new customer. An unverified e-mail is refused,
 * except from a social provider, which gets a new customer unless one already has the address. That customer gets a
 * stand-in address, never the unverified one, so the address's owner can still sign up with it.
 */
@Injectable()
export class CustomerLinkService {
  private readonly logger = new Logger(CustomerLinkService.name)

  constructor(private readonly dataSourceFactory: DataSourceFactory) {}

  async customerFor(
    { identity, handover }: Pick<SignInResult, 'identity' | 'handover'>,
    social = false
  ): Promise<string> {
    if (handover) {
      if (this.dataSourceFactory.isPlatformSignIn()) {
        return handover.customerId
      }
      this.logger.warn(
        `Ignored a commerce session from ${identity.provider} sign-in: only the commerce platform's own sign-in may hand one over`
      )
    }
    if (!identity.emailVerified && !social) {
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
      // The provider vouches for the address, the customer for the account: linking needs both
      if (!identity.emailVerified || !byEmail.emailVerified) {
        throw social
          ? new ConflictException(
              'A customer has this email address: the sign-in may not take that account'
            )
          : new ForbiddenException(
              'The account with this email address has not verified it'
            )
      }
      await customerLinkService.attachExternalId(byEmail.id, externalId)
      return byEmail.id
    }
    const email = identity.emailVerified ? identity.email : standIn(externalId)
    try {
      return (
        await customerLinkService.create({ ...identity, email }, externalId)
      ).id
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
