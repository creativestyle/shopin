import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { PinoLogger } from 'nestjs-pino'
import { randomUUID } from 'crypto'
import type {
  ConfirmedPayment,
  PaidOrder,
  PaidOrderService as PaidOrderPort,
  RefusedPayment,
} from '@core/contracts/core/data-source-interfaces'
import { isSameAmount } from '@core/contracts/core/basic-price'
import type { OrderRefusal } from '@core/contracts/cart/payment-method'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderResponseSchema } from '@core/contracts/order/order'
import { orderOutOfStockResponse } from '@core/contracts/order/order-out-of-stock'
import { MOCK_API, type MockApi } from '../client/client.module'
import { deductStock, linesOutOfStock } from '../helpers/product-stock'
import { cartsMissingPrice } from '../test-hooks/refuse-order'
import { cartOwnerStore, cartStore } from './cart.service'
import {
  nextOrderNumber,
  orderedCartStore,
  orderOwnerStore,
  orderStore,
  paymentAttemptStore,
} from './order.service'

/** A paid cart's order with no session: the mock's stores directly; the order keeps the cart's owner. */
@Injectable()
export class PaidOrderService implements PaidOrderPort {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(MOCK_API) private readonly mockApi: MockApi
  ) {
    this.logger.setContext(PaidOrderService.name)
  }

  async findOrder(cartId: string): Promise<PaidOrder | null> {
    const { orderId = '', paymentId } = orderedCartStore.get(cartId) ?? {}
    const order = orderStore.get(orderId)
    return order ? { order, paymentId } : null
  }

  /**
   * The check and the order with no `await` in between: nothing can change the cart meanwhile. A variant the cart
   * holds more of than its stock is refused (UnprocessableEntityException with orderOutOfStockResponse).
   */
  async createOrder(
    cartId: string,
    payment: ConfirmedPayment
  ): Promise<OrderResponse | null> {
    if (orderedCartStore.has(cartId)) {
      throw new ConflictException('Order already exists for this cart')
    }
    const cart = cartStore.get(cartId)
    if (!cart) {
      throw new NotFoundException(`Cart not found: ${cartId}`)
    }
    const attempt = paymentAttemptStore.get(payment.id)
    if (attempt?.cartId === cartId && attempt.refused) {
      throw new UnprocessableEntityException({
        message: 'The payment was refused before',
        reason: attempt.refused,
      })
    }
    if (!isSameAmount(cart.grandTotal, payment.amount)) {
      return null
    }
    if (attempt?.cartId !== cartId || attempt.state === 'refundDue') {
      throw new UnprocessableEntityException(
        'No payment of this id to order the cart for'
      )
    }
    // Checked against the stock now and deducted once ordered, as commercetools does in ReserveOnOrder mode
    const short = linesOutOfStock(() => this.mockApi.getFaker(), cart)
    if (short.length > 0) {
      throw new UnprocessableEntityException(orderOutOfStockResponse(short))
    }
    if (cartsMissingPrice.has(cartId)) {
      throw new UnprocessableEntityException({
        message: 'The cart cannot be ordered',
        reason: 'missingPrice' satisfies OrderRefusal['reason'],
      })
    }

    const order = OrderResponseSchema.parse({
      ...cart,
      id: `mock-order-${randomUUID()}`,
      version: 1,
      orderNumber: nextOrderNumber(),
      createdAt: new Date().toISOString(),
      orderState: 'Open',
      // Shipped only by the test hook (shipOrder)
      deliveries: [],
      returnItems: [],
      // Same source as the commercetools order mapper
      email: cart.billingAddress?.email || cart.shippingAddress?.email,
    })

    const owner = cartOwnerStore.get(cartId)
    if (owner) {
      orderOwnerStore.set(order.id, owner)
    }
    cartOwnerStore.delete(cartId)
    cartStore.delete(cartId)
    orderStore.set(order.id, order)
    deductStock(() => this.mockApi.getFaker(), cart)
    attempt.state = 'paid'
    orderedCartStore.set(cartId, {
      orderId: order.id,
      paymentId: payment.id,
    })
    this.logger.info({ orderId: order.id }, 'Order created')

    return order
  }

  async markRefundDue(cartId: string, payment: RefusedPayment): Promise<void> {
    const attempt = paymentAttemptStore.get(payment.id)
    // The attempt that ordered the cart stays its payment
    if (
      attempt?.cartId === cartId &&
      attempt.state !== 'refundDue' &&
      orderedCartStore.get(cartId)?.paymentId !== payment.id
    ) {
      attempt.state = 'refundDue'
      attempt.refused = payment.refused
    }
  }

  async markRefunded(cartId: string, payment: ConfirmedPayment): Promise<void> {
    const attempt = paymentAttemptStore.get(payment.id)
    if (attempt?.cartId === cartId && attempt.state === 'refundDue') {
      attempt.refunded = true
    }
  }
}
