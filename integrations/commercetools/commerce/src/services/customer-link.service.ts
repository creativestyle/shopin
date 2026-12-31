import { Injectable, Logger } from '@nestjs/common'
import type { Identity } from '@core/contracts/auth/identity'
import type {
  CustomerLinkService as CustomerLinkPort,
  SignInSession,
} from '@core/contracts/core/data-source-interfaces'
import type { Cart, CartUpdateAction } from '@commercetools/platform-sdk'
import { mergeGuestCart } from '@core/integration-kit'
import {
  isConcurrentModificationError,
  ServerClientService,
} from '@integrations/commercetools-core'
import { hasStatusCode } from '../helpers/has-status-code'

/** A cart's own lines (not gifts a discount adds), as the guest-cart rule compares them, with their channels. */
const mergeableLines = (cart: Cart) =>
  cart.lineItems
    .filter(({ lineItemMode }) => lineItemMode !== 'GiftLineItem')
    .map(
      ({
        id,
        productId,
        variant,
        quantity,
        distributionChannel,
        supplyChannel,
      }) => ({
        id,
        productId,
        variantId: String(variant.id),
        quantity,
        distributionChannel,
        supplyChannel,
      })
    )

/** One Custom Object per customer (its key), written for outside sign-ins only. */
const ENDED_SESSIONS_CONTAINER = 'shopin-ended-sessions'
type EndedSessions = {
  /** Each ended session's id, with the time it would have expired anyway */
  sessions: Record<string, number>
  /** Every session started until then is ended */
  allUntil?: number
}

const channel = ({ id }: { id: string }) => ({ typeId: 'channel' as const, id })

/**
 * commercetools customers for identities from an outside identity provider, through the project API (the server
 * client). commercetools' own sign-in never comes here: it hands its customer over.
 */
@Injectable()
export class CommercetoolsCustomerLinkService implements CustomerLinkPort {
  private readonly logger = new Logger(CommercetoolsCustomerLinkService.name)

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
   * What the guest owns becomes the customer's: the one owner change, made at sign-in only (not via me()). Each active
   * guest cart joins the customer's newest active cart of its currency and store by the project's rule
   * (`mergeGuestCart`) and is deleted, or becomes theirs by `setCustomerId` when they have none, or when commercetools
   * refuses the merge (a line no longer sold, say): a cart that cannot join never blocks the sign-in. Payments and
   * shopping lists by `setCustomer`, while no customer has them.
   */
  async adoptGuest(anonymousId: string, customerId: string) {
    const client = this.serverClientService.getClient()
    const guest = `anonymousId=${JSON.stringify(anonymousId)}`
    const carts = await client
      .carts()
      .get({
        queryArgs: {
          where: [guest, 'cartState="Active"', 'customerId is not defined'],
        },
      })
      .execute()
    for (const cart of carts.body.results) {
      const target = await this.activeCustomerCart(customerId, cart)
      if (target && (await this.mergeInto(target, cart))) {
        await this.deleteMerged(cart)
        continue
      }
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

  /** The guest cart's lines into `target` by `mergeGuestCart`, in one update; false when commercetools refuses it. */
  private async mergeInto(target: Cart, guestCart: Cart): Promise<boolean> {
    const { add, raise } = mergeGuestCart(
      mergeableLines(target),
      mergeableLines(guestCart)
    )
    const actions: CartUpdateAction[] = [
      ...raise.map(({ line, quantity }) => ({
        action: 'changeLineItemQuantity' as const,
        lineItemId: line.id,
        quantity,
      })),
      // the guest line's channels: a store prices (and stocks) its lines by them
      ...add.map(
        ({
          productId,
          variantId,
          quantity,
          distributionChannel,
          supplyChannel,
        }) => ({
          action: 'addLineItem' as const,
          productId,
          variantId: Number(variantId),
          quantity,
          ...(distributionChannel && {
            distributionChannel: channel(distributionChannel),
          }),
          ...(supplyChannel && { supplyChannel: channel(supplyChannel) }),
        })
      ),
    ]
    if (actions.length === 0) {
      return true
    }
    try {
      await this.serverClientService
        .getClient()
        .carts()
        .withId({ ID: target.id })
        .post({ body: { version: target.version, actions } })
        .execute()
      return true
    } catch (error) {
      this.logger.warn(
        { err: error, guestCartId: guestCart.id, cartId: target.id },
        "A guest cart did not join the customer's cart; it becomes the customer's as it is"
      )
      return false
    }
  }

  /** A guest cart whose lines joined the customer's: a delete that fails leaves it, an anonymous cart nobody reads. */
  private async deleteMerged(guestCart: Cart) {
    try {
      await this.serverClientService
        .getClient()
        .carts()
        .withId({ ID: guestCart.id })
        .delete({ queryArgs: { version: guestCart.version } })
        .execute()
    } catch (error) {
      this.logger.warn(
        { err: error, guestCartId: guestCart.id },
        'A merged guest cart was not deleted'
      )
    }
  }

  /** The customer's newest active cart a guest cart can join: same currency and store. */
  private async activeCustomerCart(customerId: string, guestCart: Cart) {
    const store = guestCart.store
      ? `store(key=${JSON.stringify(guestCart.store.key)})`
      : 'store is not defined'
    const { body } = await this.serverClientService
      .getClient()
      .carts()
      .get({
        queryArgs: {
          where: [
            `customerId=${JSON.stringify(customerId)}`,
            'cartState="Active"',
            `totalPrice(currencyCode=${JSON.stringify(guestCart.totalPrice.currencyCode)})`,
            store,
          ],
          sort: 'lastModifiedAt desc',
          limit: 1,
        },
      })
      .execute()
    return body.results[0]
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

  private async endedSessions(customerId: string) {
    try {
      const { body } = await this.serverClientService
        .getClient()
        .customObjects()
        .withContainerAndKey({
          container: ENDED_SESSIONS_CONTAINER,
          key: customerId,
        })
        .get()
        .execute()
      return { version: body.version, value: body.value as EndedSessions }
    } catch (error) {
      if (hasStatusCode(error) && error.statusCode === 404) {
        return undefined
      }
      throw error
    }
  }

  async isSessionEnded(customerId: string, session: SignInSession) {
    const ended = (await this.endedSessions(customerId))?.value
    return (
      !!ended &&
      (session.id in ended.sessions ||
        session.startedAt <= (ended.allUntil ?? 0))
    )
  }

  /** Written at the version read, so two at once both count: the later one is refused and writes on a fresh read. */
  async endSessions(customerId: string, session?: SignInSession) {
    const now = Date.now()
    for (let attempt = 1; ; attempt++) {
      const current = await this.endedSessions(customerId)
      const value: EndedSessions = {
        ...current?.value,
        sessions: Object.fromEntries([
          ...Object.entries(current?.value.sessions ?? {}).filter(
            ([, expiresAt]) => expiresAt > now
          ),
          ...(session ? [[session.id, session.expiresAt]] : []),
        ]),
        ...(!session && {
          allUntil: Math.max(now, current?.value.allUntil ?? 0),
        }),
      }
      try {
        await this.serverClientService
          .getClient()
          .customObjects()
          .post({
            body: {
              container: ENDED_SESSIONS_CONTAINER,
              key: customerId,
              value,
              // 0: none yet, so one written meanwhile is a conflict and not replaced. commercetools doesn't document
              // a version on a new object: should it answer 0 with a conflict, the next attempt sends none
              version: current?.version ?? (attempt === 1 ? 0 : undefined),
            },
          })
          .execute()
        return
      } catch (error) {
        if (attempt === 3 || !isConcurrentModificationError(error)) {
          throw error
        }
      }
    }
  }
}
