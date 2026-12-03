import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { SetPaymentMethodRequest } from '@core/contracts/cart/payment-method'
import {
  DEMO_PAYMENT_INTERFACE,
  SetPaymentMethodRequestSchema,
} from '@core/contracts/cart/payment-method'
import { isCartPaymentAuthorized } from '@core/contracts/cart/payment-authorization'
import { randomUUID } from 'crypto'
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

    // A processed payment stays, as on commercetools
    const existing = cart.paymentInfo?.payments?.[0]
    if (existing?.transactions?.some(isSuccess)) {
      if (
        existing.paymentMethodInfo?.method === validatedRequest.paymentMethodId
      ) {
        return cart
      }
      if (!isReplaceable(existing)) {
        throw new ConflictException(
          'Cannot change payment method: payment has already been successfully processed'
        )
      }
    }

    // Update cart with payment info using Payment resource structure
    // In the mock API, we simulate a Payment resource with the payment method ID stored in method
    const updatedCart: CartResponse = {
      ...cart,
      paymentInfo: {
        payments: [
          {
            typeId: 'payment',
            id: `mock-payment-${cartId}-${Date.now()}`,
            paymentMethodInfo: {
              method: validatedRequest.paymentMethodId,
              paymentInterface: validatedRequest.paymentInterface,
            },
            amountPlanned: plannedAmount(cart),
          },
        ],
      },
    }

    cartStore.set(cartId, updatedCart)
    return updatedCart
  }

  async verifyAndUpdatePaymentAmounts(cartId: string): Promise<void> {
    // In mock API, payment amounts are always set correctly when payment method is set
    // This is a no-op for mock, but in real implementation it would verify and update amounts
    const cart = await this.cartService.getCart(cartId)

    // Verify that payment exists and cart has items
    if (!cart.paymentInfo?.payments || cart.paymentInfo.payments.length === 0) {
      throw new Error('No payment method set for cart')
    }

    // Keeps the planned amount at the cart total, as commercetools does
    const [payment, ...rest] = cart.paymentInfo.payments
    const planned = plannedAmount(cart)
    if (
      payment!.amountPlanned?.centAmount === planned.centAmount &&
      payment!.amountPlanned.currencyCode === planned.currencyCode
    ) {
      return
    }
    const processed = payment!.transactions?.some(isSuccess)
    if (processed && !isReplaceable(payment!)) {
      throw new Error(
        'Payment has already been successfully processed and cannot be updated.'
      )
    }
    // A demo authorization of another amount is dropped with its payment
    const updated = processed
      ? {
          typeId: 'payment' as const,
          id: `mock-payment-${cartId}-${Date.now()}`,
          paymentMethodInfo: payment!.paymentMethodInfo,
          amountPlanned: planned,
        }
      : { ...payment!, amountPlanned: planned }
    cartStore.set(cartId, {
      ...cart,
      paymentInfo: { payments: [updated, ...rest] },
    })
  }

  async recordPaymentAuthorization(
    cartId: string,
    paymentInterface: string
  ): Promise<void> {
    if (
      !findPayment(await this.cartService.getCart(cartId), paymentInterface)
    ) {
      throw new BadRequestException(
        `No ${paymentInterface} payment on cart ${cartId}`
      )
    }
    await this.verifyAndUpdatePaymentAmounts(cartId)

    const cart = await this.cartService.getCart(cartId)
    // A repeated confirmation keeps the first authorization
    if (isCartPaymentAuthorized(cart)) {
      return
    }

    const payments = cart.paymentInfo?.payments ?? []
    const payment = findPayment(cart, paymentInterface)!
    const authorized = {
      ...payment,
      transactions: [
        ...(payment.transactions ?? []),
        {
          id: `mock-transaction-${randomUUID()}`,
          type: 'Authorization',
          amount: payment.amountPlanned!,
          state: 'Success',
        },
      ],
    }
    cartStore.set(cartId, {
      ...cart,
      paymentInfo: {
        payments: payments.map((candidate) =>
          candidate === payment ? authorized : candidate
        ),
      },
    })
  }
}

type Payment = NonNullable<
  NonNullable<CartResponse['paymentInfo']>['payments']
>[number]

function findPayment(cart: CartResponse, paymentInterface: string) {
  return cart.paymentInfo?.payments?.find(
    (payment) =>
      payment.paymentMethodInfo?.paymentInterface === paymentInterface
  )
}

function isSuccess({ state }: { state: string }) {
  return state === 'Success'
}

/** Only the demo can drop an authorization: a real provider must release its hold first. */
function isReplaceable(payment: Payment) {
  return (
    payment.paymentMethodInfo?.paymentInterface === DEMO_PAYMENT_INTERFACE &&
    !payment.transactions?.some(
      (transaction) => transaction.type === 'Charge' && isSuccess(transaction)
    )
  )
}

function plannedAmount(cart: CartResponse) {
  return {
    centAmount: cart.grandTotal.regularPriceInCents,
    currencyCode: cart.currency,
  }
}
