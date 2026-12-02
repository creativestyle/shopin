import { Injectable } from '@nestjs/common'
import type { Identity } from '@core/contracts/auth/identity'
import type { CustomerLinkService as CustomerLinkPort } from '@core/contracts/core/data-source-interfaces'
import { ServerClientService } from '@integrations/commercetools-core'

/**
 * commercetools customers for identities from an outside identity provider, through the project API (the server
 * client). commercetools' own sign-in never comes here: it hands its customer over.
 */
@Injectable()
export class CommercetoolsCustomerLinkService implements CustomerLinkPort {
  constructor(private readonly serverClientService: ServerClientService) {}

  private async findOne(field: 'externalId' | 'email', value: string) {
    const response = await this.serverClientService
      .getClient()
      .customers()
      // JSON quoting escapes quotes and backslashes in the predicate's string literal
      .get({
        queryArgs: { where: `${field}=${JSON.stringify(value)}`, limit: 1 },
      })
      .execute()
    const customer = response.body.results[0]
    return customer ? { id: customer.id } : null
  }

  findByExternalId(externalId: string) {
    return this.findOne('externalId', externalId)
  }

  findByEmail(email: string) {
    return this.findOne('email', email)
  }

  async create(identity: Identity, externalId: string) {
    const response = await this.serverClientService
      .getClient()
      .customers()
      .post({
        body: {
          email: identity.email,
          firstName: identity.firstName,
          lastName: identity.lastName,
          isEmailVerified: identity.emailVerified,
          externalId,
          // signs in only through its identity provider: no password
          authenticationMode: 'ExternalAuth',
        },
      })
      .execute()
    return { id: response.body.customer.id }
  }

  /** The guest's active carts become the customer's: the one owner change, made at sign-in only (not via me()). */
  async adoptGuest(anonymousId: string, customerId: string) {
    const client = this.serverClientService.getClient()
    const { body } = await client
      .carts()
      .get({
        queryArgs: {
          where: [
            `anonymousId=${JSON.stringify(anonymousId)}`,
            'cartState="Active"',
          ],
        },
      })
      .execute()
    for (const cart of body.results) {
      await client
        .carts()
        .withId({ ID: cart.id })
        .post({
          body: {
            version: cart.version,
            actions: [{ action: 'setCustomerId', customerId }],
          },
        })
        .execute()
    }
  }

  async attachExternalId(customerId: string, externalId: string) {
    const client = this.serverClientService.getClient()
    const { body: customer } = await client
      .customers()
      .withId({ ID: customerId })
      .get()
      .execute()
    await client
      .customers()
      .withId({ ID: customerId })
      .post({
        body: {
          version: customer.version,
          actions: [{ action: 'setExternalId', externalId }],
        },
      })
      .execute()
  }
}
