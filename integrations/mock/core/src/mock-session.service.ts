import {
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common'
import { ACCESS_TOKEN_TOKEN, COMMERCE_SESSION_TOKEN } from '@config/constants'
import { CustomerGoneError } from '@core/contracts/customer/customer'
import type {
  CommerceSession,
  TokenProvider,
} from '@core/contracts/core/request-providers'
import {
  customerOwner,
  getCustomer,
  getSessionCustomerId,
  getSessionId,
  guestOwner,
  wasDeleted,
  type MockCustomer,
} from './mock-session-store'

/**
 * Resolves the caller's mock session from the BFF access token, like `me()` in commercetools; for a sign-in that is
 * not the mock's own (an outside identity provider), from the owner the BFF session names.
 */
@Injectable()
export class MockSessionService {
  constructor(
    @Optional()
    @Inject(ACCESS_TOKEN_TOKEN)
    private readonly accessTokenProvider?: TokenProvider,
    @Optional()
    @Inject(COMMERCE_SESSION_TOKEN)
    private readonly commerceSession?: CommerceSession
  ) {}

  async getSessionId(): Promise<string | undefined> {
    return getSessionId(await this.accessTokenProvider?.getAccessToken())
  }

  async getCustomerId(): Promise<string | undefined> {
    const fromToken = getSessionCustomerId(await this.getSessionId())
    const owner = fromToken ? undefined : await this.commerceSession?.getOwner()
    return (
      fromToken ??
      (owner && 'customerId' in owner ? owner.customerId : undefined)
    )
  }

  /** Owner key for what this caller creates: the customer, or the guest session. */
  async getOwner(): Promise<string | undefined> {
    const sessionId = await this.getSessionId()
    const customerId = getSessionCustomerId(sessionId)
    if (customerId) {
      return customerOwner(customerId)
    }
    if (sessionId) {
      return guestOwner(sessionId)
    }
    const owner = await this.commerceSession?.getOwner()
    if (!owner) {
      return undefined
    }
    return 'customerId' in owner
      ? customerOwner(owner.customerId)
      : guestOwner(owner.anonymousId)
  }

  /** CustomerGoneError for a customer the back office deleted or blocked; an id the store lost is no session. */
  async requireCustomer(): Promise<MockCustomer> {
    const customerId = await this.getCustomerId()
    const customer = getCustomer(customerId)
    if (
      customer?.blocked ||
      (!customer && customerId && wasDeleted(customerId))
    ) {
      throw new CustomerGoneError()
    }
    if (!customer) {
      throw new UnauthorizedException('No customer session')
    }
    return customer
  }
}
