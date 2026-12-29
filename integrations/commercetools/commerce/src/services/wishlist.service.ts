import { Injectable, Inject, NotFoundException, Scope } from '@nestjs/common'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type {
  WishlistResponse,
  AddToWishlistRequest,
  RemoveFromWishlistRequest,
} from '@core/contracts/wishlist/wishlist'
import type { Client } from '@integrations/commercetools-core'
import { UserClientService } from '../client/user-client.service'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import { mapShoppingListToWishlist } from '../mappers/wishlist'
import { CommercetoolsStores } from '../config/stores'
import { isNotFoundError } from '../helpers/is-not-found-error'
import type { ShoppingList } from '@commercetools/platform-sdk'

@Injectable({ scope: Scope.REQUEST })
export class WishlistService {
  private static readonly DEFAULT_WISHLIST_NAME = 'Wishlist'

  constructor(
    private readonly userClientService: UserClientService,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly stores: CommercetoolsStores,
    @Inject(COMMERCETOOLS_CLIENT) private readonly productClient: Client
  ) {}

  /** Priced and tailored like the product page: by the store, read with the project client */
  private async toWishlist(list: ShoppingList, language: string) {
    const prices = await this.stores.priceSelection(language)
    return mapShoppingListToWishlist(
      list,
      language,
      this.productClient,
      prices,
      this.stores.storeKey(language)
    )
  }

  private async getCurrentLanguage(): Promise<string> {
    return this.languageProvider.getCurrentLanguage()
  }

  private async getClient() {
    return this.userClientService.getClient()
  }

  async getWishlist(
    wishlistId: string,
    page?: number,
    limit?: number
  ): Promise<WishlistResponse & { version: number }> {
    const currentLanguage = await this.getCurrentLanguage()
    const client = await this.getClient()

    let response
    try {
      response = await client
        .me()
        .shoppingLists()
        .withId({ ID: wishlistId })
        .get({
          queryArgs: {
            expand: ['lineItems[*].variant'],
          },
        })
        .execute()
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Wishlist not found: ${wishlistId}`)
      }
      throw error
    }

    const fullWishlist = await this.toWishlist(response.body, currentLanguage)

    if (page !== undefined && limit !== undefined && limit > 0) {
      const offset = (page - 1) * limit
      const paginatedItems = fullWishlist.items.slice(offset, offset + limit)

      return {
        ...fullWishlist,
        items: paginatedItems,
      }
    }

    return fullWishlist
  }

  async getOrCreateWishlist(): Promise<WishlistResponse> {
    const currentLanguage = await this.getCurrentLanguage()
    const client = await this.getClient()

    // Try to find existing wishlist
    const existingResponse = await client
      .me()
      .shoppingLists()
      .get({
        queryArgs: {
          limit: 1,
          expand: ['lineItems[*].variant'],
        },
      })
      .execute()

    if (existingResponse.body.results.length > 0) {
      return await this.toWishlist(
        existingResponse.body.results[0],
        currentLanguage
      )
    }

    // Create new wishlist if none exists
    const createResponse = await client
      .me()
      .shoppingLists()
      .post({
        body: {
          name: {
            [currentLanguage]: WishlistService.DEFAULT_WISHLIST_NAME,
          },
        },
      })
      .execute()

    return await this.toWishlist(createResponse.body, currentLanguage)
  }

  async addToWishlist(
    wishlistId: string,
    request: AddToWishlistRequest
  ): Promise<WishlistResponse> {
    return this.addItemsToWishlist(wishlistId, [request])
  }

  /** One update for all items: commercetools takes all of them or none */
  async addItemsToWishlist(
    wishlistId: string,
    items: AddToWishlistRequest[],
    options?: { expectedVersion?: number }
  ): Promise<WishlistResponse> {
    const currentLanguage = await this.getCurrentLanguage()
    const client = await this.getClient()
    const version =
      options?.expectedVersion ?? (await this.getWishlist(wishlistId)).version

    const response = await client
      .me()
      .shoppingLists()
      .withId({ ID: wishlistId })
      .post({
        body: {
          version,
          actions: items.map(({ productId, variantId }) => ({
            action: 'addLineItem',
            productId: productId!,
            variantId: variantId ? parseInt(variantId, 10) : undefined,
            quantity: 1,
          })),
        },
        queryArgs: {
          expand: ['lineItems[*].variant'],
        },
      })
      .execute()

    return await this.toWishlist(response.body, currentLanguage)
  }

  async removeFromWishlist(
    wishlistId: string,
    request: RemoveFromWishlistRequest
  ): Promise<WishlistResponse> {
    const currentLanguage = await this.getCurrentLanguage()
    const client = await this.getClient()

    // Get current version
    const wishlist = await this.getWishlist(wishlistId)

    const response = await client
      .me()
      .shoppingLists()
      .withId({ ID: wishlistId })
      .post({
        body: {
          version: wishlist.version,
          actions: [
            {
              action: 'removeLineItem',
              lineItemId: request.lineItemId,
            },
          ],
        },
        queryArgs: {
          expand: ['lineItems[*].variant'],
        },
      })
      .execute()

    return await this.toWishlist(response.body, currentLanguage)
  }
}
