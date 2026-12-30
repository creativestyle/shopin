import {
  AddToCartRequestSchema,
  UpdateCartItemRequestSchema,
  RemoveCartItemRequestSchema,
  CartResponseSchema,
  ApplyDiscountCodeRequestSchema,
  RemoveDiscountCodeRequestSchema,
  SetCartFieldsRequestSchema,
  type CartResponse,
  type SetCartFieldsRequest,
} from '@core/contracts/cart/cart'
import { BaseService } from '@/lib/bff/services/base-service'
import { toPromoCodeError } from '../promo-code-error'
import { isSignedOutResponse } from '@/lib/bff/utils/signed-out'
import { toInsufficientStockError } from '../to-insufficient-stock-error'

/**
 * Service for cart operations only (get cart, add/update/remove items).
 * Checkout-related operations (shipping, addresses, payment method) live in lib/bff.
 */
export class CartService extends BaseService {
  /**
   * Get the current cart
   */
  async getCart(): Promise<CartResponse | null> {
    const data = await this.get<CartResponse | null>('/cart', {
      allowEmpty: true,
    })

    if (!data) {
      return null
    }

    return CartResponseSchema.parse(data)
  }

  /**
   * Add item to cart
   */
  async addItem(request: {
    productId: string
    variantId?: string
    quantity: number
  }): Promise<CartResponse> {
    const validatedRequest = AddToCartRequestSchema.parse(request)
    const data = await this.post<CartResponse>(
      '/cart/items',
      validatedRequest,
      {
        // A refusal for stock carries the available quantity; anything else falls through
        onError: async (response) => {
          const refused = await toInsufficientStockError(response)
          if (refused) {
            throw refused
          }
          return undefined
        },
      }
    )
    return CartResponseSchema.parse(data)
  }

  /**
   * Update cart item quantity
   */
  async updateItem(request: {
    lineItemId: string
    quantity: number
  }): Promise<CartResponse> {
    // The BFF reads 0 as removal; the storefront removes a line only through removeItem
    const validatedRequest = UpdateCartItemRequestSchema.refine(
      ({ quantity }) => quantity >= 1
    ).parse(request)
    const data = await this.put<CartResponse>('/cart/items', validatedRequest)
    return CartResponseSchema.parse(data)
  }

  /**
   * Remove item from cart
   */
  async removeItem(request: { lineItemId: string }): Promise<CartResponse> {
    const validatedRequest = RemoveCartItemRequestSchema.parse(request)
    const data = await this.delete<CartResponse>(
      '/cart/items',
      validatedRequest
    )
    return CartResponseSchema.parse(data)
  }

  /** Custom onError because the default handling discards the body, and we need its reason. */
  async applyDiscountCode(request: { code: string }): Promise<CartResponse> {
    const validatedRequest = ApplyDiscountCodeRequestSchema.parse(request)
    const data = await this.post<CartResponse>(
      '/cart/discount-code',
      validatedRequest,
      {
        onError: async (response) => {
          // Fall through so the base service throws RateLimitError or SignedOutError.
          if (
            response.status === 429 ||
            (await isSignedOutResponse(response))
          ) {
            return undefined
          }
          throw await toPromoCodeError(response)
        },
      }
    )
    return CartResponseSchema.parse(data)
  }

  /**
   * Remove an applied promo code
   */
  async removeDiscountCode(request: {
    discountCodeId: string
  }): Promise<CartResponse> {
    const validatedRequest = RemoveDiscountCodeRequestSchema.parse(request)
    const data = await this.delete<CartResponse>(
      '/cart/discount-code',
      validatedRequest
    )
    return CartResponseSchema.parse(data)
  }

  /** A null value removes the field. */
  async setCartFields(request: SetCartFieldsRequest): Promise<CartResponse> {
    const validatedRequest = SetCartFieldsRequestSchema.parse(request)
    const data = await this.put<CartResponse>('/cart/fields', validatedRequest)
    return CartResponseSchema.parse(data)
  }

  /**
   * Clear cart ID cookie
   */
  async clearCartId(): Promise<void> {
    await this.delete<void>('/cart')
  }
}
