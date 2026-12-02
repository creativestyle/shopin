import { Inject, Injectable, Scope } from '@nestjs/common'
import type {
  CommerceOwner,
  CommerceSession,
} from '@core/contracts/core/request-providers'
import { TokenStorageService } from './token-storage.service'
import { PLATFORM_SIGN_IN } from '../../shop/shop'

/**
 * Whom commerce acts for, from the session cookie only: the linked customer, else the guest's anonymous id. Set only
 * when the sign-in is not the commerce platform's own; that one acts with its own token (TokenProvider).
 */
@Injectable({ scope: Scope.REQUEST })
export class CommerceSessionProvider implements CommerceSession {
  constructor(
    private readonly tokenStorageService: TokenStorageService,
    @Inject(PLATFORM_SIGN_IN) private readonly platformSignIn: boolean
  ) {}

  async getOwner(): Promise<CommerceOwner | undefined> {
    if (this.platformSignIn) {
      return undefined
    }
    const customerId = await this.tokenStorageService.getLinkedCustomerId()
    if (customerId) {
      return { customerId }
    }
    const anonymousId = await this.tokenStorageService.getAnonymousId()
    return anonymousId ? { anonymousId } : undefined
  }
}
