import { Injectable, NotFoundException } from '@nestjs/common'
import { randomUUID } from 'crypto'
import type { Identity } from '@core/contracts/auth/identity'
import type {
  CustomerLinkService as CustomerLinkPort,
  SignInSession,
} from '@core/contracts/core/data-source-interfaces'
import {
  findCustomerByEmail,
  findCustomerByExternalId,
  getCustomer,
  isSessionEnded,
  markSessionEnded,
  saveCustomer,
  signedIn,
} from '@integrations/mock-core'

/** Mock customers for identities from an outside identity provider. */
@Injectable()
export class CustomerLinkService implements CustomerLinkPort {
  async findByExternalId(externalId: string) {
    const customer = findCustomerByExternalId(externalId)
    return customer ? { id: customer.id } : null
  }

  async findByEmail(email: string) {
    const customer = findCustomerByEmail(email)
    return customer
      ? { id: customer.id, emailVerified: customer.isEmailVerified }
      : null
  }

  async create(identity: Identity, externalId: string) {
    const id = `mock-customer-${randomUUID()}`
    saveCustomer({
      id,
      email: identity.email.trim(),
      firstName: identity.firstName,
      lastName: identity.lastName,
      version: 1,
      // signs in only through its identity provider
      passwordHash: '',
      isEmailVerified: identity.emailVerified,
      addresses: [],
      externalId,
    })
    return { id }
  }

  /** The guest's carts and orders become the customer's, as at the mock's own sign-in. */
  async adoptGuest(anonymousId: string, customerId: string) {
    signedIn(anonymousId, customerId)
  }

  async attachExternalId(customerId: string, externalId: string) {
    const customer = getCustomer(customerId)
    if (!customer) {
      throw new NotFoundException('Customer not found')
    }
    // One external id per customer, as on commercetools: linking another provider replaces the first
    saveCustomer({ ...customer, externalId })
  }

  async endSessions(customerId: string, session?: SignInSession) {
    markSessionEnded(customerId, session)
  }

  async isSessionEnded(customerId: string, session: SignInSession) {
    return isSessionEnded(customerId, session)
  }
}
