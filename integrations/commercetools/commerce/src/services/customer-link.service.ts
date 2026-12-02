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

  private async findOne(field: 'externalId' | 'lowercaseEmail', value: string) {
    const response = await this.serverClientService
      .getClient()
      .customers()
      // JSON quoting escapes quotes and backslashes in the predicate's string literal
      .get({
        queryArgs: { where: `${field}=${JSON.stringify(value)}`, limit: 1 },
      })
      .execute()
    return response.body.results[0]
  }

  async findByExternalId(externalId: string) {
    const customer = await this.findOne('externalId', externalId)
    return customer ? { id: customer.id } : null
  }

  async findByEmail(email: string) {
    // commercetools keeps the letter case typed and ignores it at sign-in; the lookup does too (as the mock does)
    const customer = await this.findOne(
      'lowercaseEmail',
      email.trim().toLowerCase()
    )
    return customer
      ? { id: customer.id, emailVerified: customer.isEmailVerified }
      : null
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

  /**
   * What the guest owns becomes the customer's: the one owner change, made at sign-in only (not via me()). Active
   * carts by `setCustomerId`; payments and shopping lists by `setCustomer`, while no customer has them.
   */
  async adoptGuest(anonymousId: string, customerId: string) {
    const client = this.serverClientService.getClient()
    const guest = `anonymousId=${JSON.stringify(anonymousId)}`
    const carts = await client
      .carts()
      .get({ queryArgs: { where: [guest, 'cartState="Active"'] } })
      .execute()
    for (const { id, version } of carts.body.results) {
      await client
        .carts()
        .withId({ ID: id })
        .post({
          body: { version, actions: [{ action: 'setCustomerId', customerId }] },
        })
        .execute()
    }
    const customer = { typeId: 'customer' as const, id: customerId }
    const unowned = { queryArgs: { where: [guest, 'customer is not defined'] } }
    const payments = await client.payments().get(unowned).execute()
    for (const { id, version } of payments.body.results) {
      await client
        .payments()
        .withId({ ID: id })
        .post({
          body: { version, actions: [{ action: 'setCustomer', customer }] },
        })
        .execute()
    }
    const lists = await client.shoppingLists().get(unowned).execute()
    for (const { id, version } of lists.body.results) {
      await client
        .shoppingLists()
        .withId({ ID: id })
        .post({
          body: { version, actions: [{ action: 'setCustomer', customer }] },
        })
        .execute()
    }
  }

  /**
   * A commercetools customer has one `externalId`: linked to one outside provider at a time, so linking it to another
   * replaces the first.
   */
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
