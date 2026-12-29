import { Injectable, Logger, NotFoundException } from '@nestjs/common'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import type {
  WishlistResponse,
  AddToWishlistRequest,
  RemoveFromWishlistRequest,
} from '@core/contracts/wishlist/wishlist'
import { WishlistIdService } from '../wishlist-id/wishlist-id.service'
import { TokenProvider } from '../../common/token-management/token-provider'
import { TokenStorageService } from '../../common/token-management/token-storage.service'
import { BaseAuthenticatedService } from '../auth/base-authenticated.service'

type GuestWishlistItem = { productId: string; variantId?: string }

/** By product only: another variant of a product on the list is not missing */
function missingFrom(
  wishlist: WishlistResponse,
  items: GuestWishlistItem[]
): GuestWishlistItem[] {
  const held = new Set(wishlist.items.map((item) => item.product.id))
  return items.filter((item) => !held.has(item.productId))
}

@Injectable()
export class WishlistService extends BaseAuthenticatedService {
  private readonly logger = new Logger(WishlistService.name)

  constructor(
    dataSourceFactory: DataSourceFactory,
    private readonly wishlistIdService: WishlistIdService,
    tokenProvider: TokenProvider,
    tokenStorageService: TokenStorageService
  ) {
    super(tokenProvider, tokenStorageService, dataSourceFactory)
  }

  private getWishlistService() {
    return this.dataSourceFactory.getServices().wishlistService
  }

  async getWishlist(
    page?: number,
    limit?: number
  ): Promise<WishlistResponse | null> {
    const wishlistId = await this.getWishlistId()
    if (!wishlistId) {
      return null
    }

    const wishlistService = this.getWishlistService()
    try {
      return await wishlistService.getWishlist(wishlistId, page, limit)
    } catch (error) {
      if (error instanceof NotFoundException) {
        await this.clearStaleWishlistId(wishlistId)
        return null
      }
      throw error
    }
  }

  async addToWishlist(
    request: AddToWishlistRequest
  ): Promise<WishlistResponse> {
    return this.withWishlistId((wishlistId) =>
      this.getWishlistService().addToWishlist(wishlistId, request)
    )
  }

  async removeFromWishlist(
    request: RemoveFromWishlistRequest
  ): Promise<WishlistResponse> {
    return this.withWishlistId((wishlistId) =>
      this.getWishlistService().removeFromWishlist(wishlistId, request)
    )
  }

  /**
   * Runs an operation against the current wishlist. If the stored wishlist ID no longer
   * exists in the data source (e.g. deleted, or created by another data source),
   * the stale cookie is cleared and the operation is retried once on a fresh wishlist.
   *
   * A 404 from the operation can also mean a nested resource is missing (e.g. a line
   * item that was already removed). Only reset the wishlist ID when the wishlist
   * itself is confirmed missing; otherwise rethrow so the existing wishlist is kept.
   */
  private async withWishlistId(
    operation: (wishlistId: string) => Promise<WishlistResponse>
  ): Promise<WishlistResponse> {
    const wishlistId = await this.getOrCreateWishlistId()
    try {
      return await operation(wishlistId)
    } catch (error) {
      if (
        !(error instanceof NotFoundException) ||
        (await this.wishlistExists(wishlistId))
      ) {
        throw error
      }
      await this.clearStaleWishlistId(wishlistId)
      return await operation(await this.getOrCreateWishlistId())
    }
  }

  private async wishlistExists(wishlistId: string): Promise<boolean> {
    try {
      await this.getWishlistService().getWishlist(wishlistId)
      return true
    } catch (error) {
      if (error instanceof NotFoundException) {
        return false
      }
      throw error
    }
  }

  /**
   * Clears every cookie that holds the stale wishlist ID. getWishlistId() can fall
   * back to the guest cookie for a logged-in user, so the source cookie is matched
   * by value rather than inferred from the login status.
   */
  private async clearStaleWishlistId(wishlistId: string): Promise<void> {
    this.logger.warn(`Clearing stale wishlist ID: ${wishlistId}`)
    const [loggedInWishlistId, guestWishlistId] = await Promise.all([
      this.wishlistIdService.getLoggedInWishlistId(),
      this.wishlistIdService.getGuestWishlistId(),
    ])
    if (loggedInWishlistId === wishlistId) {
      await this.wishlistIdService.deleteLoggedInWishlistId()
    }
    if (guestWishlistId === wishlistId) {
      await this.wishlistIdService.deleteGuestWishlistId()
    }
  }

  /**
   * Fetches guest wishlist items in a format suitable for merging after login.
   * This should be called before authentication while the anonymous session is still active.
   * @returns Array of items with productId and variantId, or empty array if no wishlist or on error
   */
  async getGuestWishlistItemsForMerge(): Promise<GuestWishlistItem[]> {
    try {
      const guestWishlist = await this.getWishlist()
      if (!guestWishlist) {
        return []
      }

      return guestWishlist.items.map((item) => ({
        productId: item.product.id,
        variantId: item.product.variantId,
      }))
    } catch (error) {
      this.logger.warn(
        { err: error },
        'Failed to fetch guest wishlist items for merge'
      )
      return []
    }
  }

  /**
   * Setup wishlist after user login.
   * Merges items from guest wishlist into the logged-in user's wishlist.
   * @param guestWishlistId - Optional guest wishlist ID to delete cookie
   * @param guestWishlistItems - Guest wishlist items to merge (fetched before login)
   */
  async setupWishlistAfterLogin(
    guestWishlistId?: string,
    guestWishlistItems?: GuestWishlistItem[]
  ): Promise<void> {
    // Delete guest wishlist cookie
    if (guestWishlistId) {
      await this.wishlistIdService.deleteGuestWishlistId()
    }

    // Get or create the logged-in user's wishlist
    const wishlistService = this.getWishlistService()
    const wishlist = await wishlistService.getOrCreateWishlist()

    if (wishlist) {
      await this.wishlistIdService.setLoggedInWishlistId(wishlist.id)
      await this.mergeGuestItems(wishlist, guestWishlistItems ?? [])
    }
  }

  /** Adds the guest items whose product the wishlist does not hold yet: in one call, else one by one */
  private async mergeGuestItems(
    wishlist: WishlistResponse,
    guestItems: GuestWishlistItem[]
  ): Promise<void> {
    let missing = missingFrom(wishlist, guestItems)
    if (missing.length === 0) {
      return
    }

    const wishlistService = this.getWishlistService()
    if (wishlistService.addItemsToWishlist) {
      try {
        await wishlistService.addItemsToWishlist(wishlist.id, missing, {
          expectedVersion: wishlist.version,
        })
        this.logger.log(
          `Merged ${missing.length} products from guest wishlist to customer wishlist`
        )
        return
      } catch (error) {
        this.logger.warn(
          { err: error },
          'Failed to merge the guest wishlist in one call, adding what is missing one by one'
        )
        // The call may have landed without an answer, or another sign-in added the items: never add them twice
        missing = missingFrom(
          await wishlistService.getWishlist(wishlist.id),
          missing
        )
      }
    }

    for (const item of missing) {
      try {
        await this.addToWishlist(item)
        this.logger.log(
          `Merged product ${item.productId} from guest wishlist to customer wishlist`
        )
      } catch (error) {
        this.logger.warn(
          { err: error },
          `Failed to merge product ${item.productId} from guest wishlist`
        )
      }
    }
  }

  /**
   * Get wishlist ID from wishlist ID service, or create a new wishlist if none exists.
   * This method does not fetch the full wishlist, only gets/creates the wishlist ID.
   */
  private async getOrCreateWishlistId(): Promise<string> {
    const wishlistId = await this.getWishlistId()
    if (wishlistId) {
      return wishlistId
    }

    await this.ensureSession()

    const wishlistService = this.getWishlistService()
    const wishlist = await wishlistService.getOrCreateWishlist()

    await this.setWishlistId(wishlist.id)

    return wishlist.id
  }

  /**
   * Gets the current wishlist ID (logged-in or guest)
   * @returns Wishlist ID or undefined if none exists
   */
  private async getWishlistId(): Promise<string | undefined> {
    const isLoggedIn = await this.isLoggedIn()

    if (isLoggedIn) {
      const wishlistId = await this.wishlistIdService.getLoggedInWishlistId()
      if (wishlistId) {
        return wishlistId
      }
    }

    return await this.wishlistIdService.getGuestWishlistId()
  }

  /**
   * Sets the wishlist ID in the appropriate cookie based on login status
   */
  private async setWishlistId(wishlistId: string): Promise<void> {
    const isLoggedIn = await this.isLoggedIn()
    if (isLoggedIn) {
      await this.wishlistIdService.setLoggedInWishlistId(wishlistId)
    } else {
      await this.wishlistIdService.setGuestWishlistId(wishlistId)
    }
  }
}
