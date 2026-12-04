import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import type { SetPaymentMethodRequest } from '@core/contracts/cart/payment-method'
import {
  DEMO_PAYMENT_PROVIDER,
  SetPaymentMethodRequestSchema,
} from '@core/contracts/cart/payment-method'
import { CartService, cartStore } from './cart.service'

type PaymentInfo = NonNullable<CartResponse['paymentInfo']>

/** The authorization recorded on each cart's payment; the neutral cart shows it only as `pending`. */
const authorizationStore = new Map<
  string,
  { provider: string; amount: BasicPriceResponse }
>()

/** True when the cart's payment holds an authorization that covers the cart total. */
export function isCartPaymentAuthorized(cart: CartResponse): boolean {
  const authorization = authorizationStore.get(cart.id)
  return (
    !!authorization &&
    authorization.provider === cart.paymentInfo?.provider &&
    covers(authorization.amount, cart.grandTotal)
  )
}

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
    const existing = cart.paymentInfo
    if (existing && isProcessed(cartId, existing)) {
      if (existing.method === validatedRequest.paymentMethodId) {
        return cart
      }
      if (!isReplaceable(existing)) {
        throw new ConflictException(
          'Cannot change payment method: payment has already been successfully processed'
        )
      }
    }
    authorizationStore.delete(cartId)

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
    const { amount } = cart.paymentInfo
    if (
      amount.regularPriceInCents === cart.grandTotal.regularPriceInCents &&
      amount.currency === cart.grandTotal.currency
    ) {
      return
    }
    if (isProcessed(cartId, cart.paymentInfo)) {
      if (!isReplaceable(cart.paymentInfo)) {
        throw new ConflictException(
          'Payment has already been successfully processed and cannot be updated.'
        )
      }
      // A demo authorization of another amount lapses
      authorizationStore.delete(cartId)
    }
    cartStore.set(cartId, {
      ...cart,
      paymentInfo: { ...cart.paymentInfo, amount: cart.grandTotal },
    })
  }

  async recordPaymentAuthorization(
    cartId: string,
    provider: string
  ): Promise<void> {
    if (
      (await this.cartService.getCart(cartId)).paymentInfo?.provider !==
      provider
    ) {
      throw new BadRequestException(`No ${provider} payment on cart ${cartId}`)
    }
    await this.verifyAndUpdatePaymentAmounts(cartId)

    const cart = await this.cartService.getCart(cartId)
    // A repeated confirmation keeps the first authorization
    if (isCartPaymentAuthorized(cart)) {
      return
    }
    authorizationStore.set(cartId, {
      provider,
      amount: cart.paymentInfo!.amount,
    })
  }
}

function covers(amount: BasicPriceResponse, total: BasicPriceResponse) {
  return (
    amount.currency === total.currency &&
    amount.regularPriceInCents >= total.regularPriceInCents
  )
}

function isProcessed(cartId: string, payment: PaymentInfo) {
  return authorizationStore.has(cartId) || payment.status === 'paid'
}

/** Only the demo can drop an authorization: a real provider must release its hold first. */
function isReplaceable(payment: PaymentInfo) {
  return payment.provider === DEMO_PAYMENT_PROVIDER && payment.status !== 'paid'
}
