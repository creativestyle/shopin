import { Injectable } from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { SetPaymentMethodRequest } from '@core/contracts/cart/payment-method'
import { SetPaymentMethodRequestSchema } from '@core/contracts/cart/payment-method'
import { CartService, cartStore } from './cart.service'

@Injectable()
export class CartPaymentService {
  constructor(private readonly cartService: CartService) {}

  async setPaymentMethod(
    cartId: string,
    request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    const validatedRequest = SetPaymentMethodRequestSchema.parse(request)
    const cart = await this.cartService.getCart(cartId)

    // The mock has no payment provider behind it: nothing is charged yet
    const updatedCart: CartResponse = {
      ...cart,
      paymentInfo: {
        method: validatedRequest.paymentMethodId,
        provider: validatedRequest.provider,
        name: validatedRequest.paymentMethodName,
        status: 'pending',
        amount: cart.grandTotal,
      },
    }

    cartStore.set(cartId, updatedCart)
    return updatedCart
  }

  /** The cart may have changed since the payment was set (a discount code, a quantity): bring its amount up to date. */
  async verifyAndUpdatePaymentAmounts(cartId: string): Promise<void> {
    const cart = await this.cartService.getCart(cartId)
    if (!cart.paymentInfo) {
      throw new Error('No payment method set for cart')
    }
    cartStore.set(cartId, {
      ...cart,
      paymentInfo: { ...cart.paymentInfo, amount: cart.grandTotal },
    })
  }
}
