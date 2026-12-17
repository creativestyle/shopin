import {
  ConflictException,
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
} from '@core/contracts/core/data-source-interfaces'
import { isSameAmount } from '@core/contracts/core/basic-price'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderResponseSchema } from '@core/contracts/order/order'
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
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(PaidOrderService.name)
  }

  async findOrder(cartId: string): Promise<PaidOrder | null> {
    const { orderId = '', paymentId } = orderedCartStore.get(cartId) ?? {}
    const order = orderStore.get(orderId)
    return order ? { order, paymentId } : null
  }

  /** The check and the order with no `await` in between: nothing can change the cart meanwhile. */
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
    if (!isSameAmount(cart.grandTotal, payment.amount)) {
      return null
    }
    const attempt = paymentAttemptStore.get(payment.id)
    if (attempt?.cartId !== cartId || attempt.state === 'refundDue') {
      throw new UnprocessableEntityException(
        'No payment of this id to order the cart for'
      )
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
    attempt.state = 'paid'
    orderedCartStore.set(cartId, {
      orderId: order.id,
      paymentId: payment.id,
    })
    this.logger.info({ orderId: order.id }, 'Order created')

    return order
  }

  async markRefundDue(
    cartId: string,
    payment: ConfirmedPayment
  ): Promise<void> {
    const attempt = paymentAttemptStore.get(payment.id)
    if (attempt?.cartId === cartId) {
      attempt.state = 'refundDue'
    }
  }
}
