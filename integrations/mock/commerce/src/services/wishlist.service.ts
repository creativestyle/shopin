import { Injectable, Inject, NotFoundException } from '@nestjs/common'
import { PinoLogger } from 'nestjs-pino'
import { MOCK_API, MockApi } from '../client/client.module'
import { LANGUAGE_TOKEN } from '@core/i18n'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type {
  WishlistResponse,
  AddToWishlistRequest,
  RemoveFromWishlistRequest,
  WishlistItemResponse,
} from '@core/contracts/wishlist/wishlist'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import { randomUUID } from 'crypto'
import { generateSeed } from '../helpers/generateSeed'
import {
  createShopinProductCardList,
  withShopinVariantSummary,
} from '../generators'

// Simple in-memory store for mock wishlists
// Wishlist IDs can be stored in localStorage on the client side
export const wishlistStore = new Map<string, WishlistResponse>()

/** A generated card as the wishlist keeps it: the requested product and one variant (the requested one, else the first), as on commercetools. */
export function wishlistProduct(
  card: ProductCardResponse,
  { productId, variantId }: AddToWishlistRequest,
  currency: string
): ProductCardResponse {
  return {
    ...card,
    id: productId!,
    ...(variantId && { variantId }),
    variantCount: undefined,
    price: card.price && { ...card.price, currency },
  }
}

@Injectable()
export class WishlistService {
  constructor(
    @Inject(MOCK_API) private readonly mockApi: MockApi,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly logger: PinoLogger
  ) {
    this.logger.setContext(WishlistService.name)
  }

  async getWishlist(
    wishlistId: string,
    page?: number,
    limit?: number
  ): Promise<WishlistResponse> {
    const wishlist = wishlistStore.get(wishlistId)
    if (!wishlist) {
      this.logger.warn({ wishlistId }, 'Wishlist not found')
      throw new NotFoundException(`Wishlist not found: ${wishlistId}`)
    }

    if (page !== undefined && limit !== undefined && limit > 0) {
      const offset = (page - 1) * limit
      const paginatedItems = wishlist.items.slice(offset, offset + limit)

      return {
        ...wishlist,
        items: paginatedItems,
      }
    }

    return wishlist
  }

  async getOrCreateWishlist(): Promise<WishlistResponse> {
    const wishlistId = `mock-wishlist-${randomUUID()}`
    const wishlist: WishlistResponse = {
      id: wishlistId,
      items: [],
      itemCount: 0,
    }
    wishlistStore.set(wishlistId, wishlist)
    this.logger.info({ wishlistId }, 'Created new wishlist')
    return wishlist
  }

  async addToWishlist(
    wishlistId: string,
    request: AddToWishlistRequest
  ): Promise<WishlistResponse> {
    return this.addItemsToWishlist(wishlistId, [request])
  }

  /** All items or none; the mock's lists have no version, so nothing is refused as a conflict */
  async addItemsToWishlist(
    wishlistId: string,
    items: AddToWishlistRequest[]
  ): Promise<WishlistResponse> {
    const wishlist = await this.getWishlist(wishlistId)
    const added = items.map((item) => this.createItem(item))
    const updatedWishlist: WishlistResponse = {
      ...wishlist,
      items: [...wishlist.items, ...added],
      itemCount: wishlist.items.length + added.length,
    }

    wishlistStore.set(wishlistId, updatedWishlist)
    for (const { id: lineItemId, product } of added) {
      this.logger.info(
        { wishlistId, productId: product.id, lineItemId },
        'Added to wishlist'
      )
    }
    return updatedWishlist
  }

  private createItem(request: AddToWishlistRequest): WishlistItemResponse {
    // Generate product data using faker with deterministic seed
    const faker = this.mockApi.getFaker()
    const seed = generateSeed(`product-${request.productId}`)
    faker.seed(seed)

    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const currency = resolveCurrencyFromLanguage(currentLanguage)

    const [productCard] = withShopinVariantSummary(
      faker,
      createShopinProductCardList(faker, 1)
    )

    return {
      id: `wishlist-item-${randomUUID()}`,
      product: wishlistProduct(productCard, request, currency),
    }
  }

  async removeFromWishlist(
    wishlistId: string,
    request: RemoveFromWishlistRequest
  ): Promise<WishlistResponse> {
    const wishlist = await this.getWishlist(wishlistId)
    const { lineItemId } = request

    const itemIndex = wishlist.items.findIndex((item) => item.id === lineItemId)

    if (itemIndex === -1) {
      this.logger.warn({ wishlistId, lineItemId }, 'Wishlist item not found')
      throw new NotFoundException(
        `Wishlist item not found: ${lineItemId} in wishlist ${wishlistId}`
      )
    }

    const updatedItems = wishlist.items.filter((item) => item.id !== lineItemId)

    const updatedWishlist: WishlistResponse = {
      ...wishlist,
      items: updatedItems,
      itemCount: updatedItems.length,
    }

    wishlistStore.set(wishlistId, updatedWishlist)
    this.logger.info({ wishlistId, lineItemId }, 'Removed item from wishlist')
    return updatedWishlist
  }
}
