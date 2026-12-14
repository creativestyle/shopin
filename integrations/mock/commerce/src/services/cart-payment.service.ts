import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type {
  PaymentAttempt,
  PaymentStart,
} from '@core/contracts/core/data-source-interfaces'
import type { SetPaymentMethodRequest } from '@core/contracts/cart/payment-method'
import { SetPaymentMethodRequestSchema } from '@core/contracts/cart/payment-method'
import { CartService, cartStore, saveCart } from './cart.service'
import { paymentAttemptStore } from './order.service'

@Injectable()
export class CartPaymentService {
  constructor(private readonly cartService: CartService) {}

  async setPaymentMethod(
    cartId: string,
    request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    const validatedRequest = SetPaymentMethodRequestSchema.parse(request)
    const cart = await this.cartService.getCart(cartId)

    // A processed payment stays, as on commercetools
    if (cart.paymentInfo?.status === 'paid') {
      if (cart.paymentInfo.method === validatedRequest.paymentMethodId) {
        return cart
      }
      throw new ConflictException(
        'Cannot change payment method: payment has already been successfully processed'
      )
    }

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

    saveCart(updatedCart)
    return this.cartService.getCart(cartId)
  }

  /** A new attempt; the cart's payment shows the amount it started at. A start racing another is refused (409). */
  async startPayment(cartId: string, payment: PaymentStart): Promise<void> {
    const cart = await this.cartService.getCart(cartId)
    if (!cart.paymentInfo) {
      throw new BadRequestException('No payment method set for cart')
    }
    // As commercetools' version check: the cart was written to since it was read, or another attempt began since
    // the caller checked
    if (
      cartStore.get(cartId)?.version !== cart.version ||
      [...paymentAttemptStore].findLast(([, a]) => a.cartId === cartId)?.[0] !==
        payment.after
    ) {
      throw new ConflictException('The cart changed while starting a payment')
    }
    paymentAttemptStore.set(payment.id, { cartId, state: 'started' })
    saveCart({
      ...cart,
      paymentInfo: { ...cart.paymentInfo, amount: payment.amount },
    })
  }

  async getPaymentAttempts(cartId: string): Promise<PaymentAttempt[]> {
    return [...paymentAttemptStore]
      .filter(([, attempt]) => attempt.cartId === cartId)
      .map(([id, { state }]) => ({ id, state }))
  }
}
