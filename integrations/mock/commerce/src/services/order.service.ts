import { Injectable, NotFoundException } from '@nestjs/common'
import { PinoLogger } from 'nestjs-pino'
import { DEFAULT_ORDER_PAGE_SIZE } from '@core/contracts/order/order'
import type { PaymentAttempt } from '@core/contracts/core/data-source-interfaces'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
  OrderSummaryResponse,
} from '@core/contracts/order/order'
import {
  MockSessionService,
  customerOwner,
  guestOwner,
  onSignIn,
} from '@integrations/mock-core'

// Orders by id; only their owner reads one (`getOrder`)
export const orderStore = new Map<string, OrderResponse>()
// Order id -> mock session that placed it, for the customer's order history
export const orderOwnerStore = new Map<string, string>()
// Cart id -> its order and the payment that paid it, so a repeated order answers 409 like commercetools
export const orderedCartStore = new Map<
  string,
  { orderId: string; paymentId: string }
>()
// Provider payment id -> its attempt on a cart (startPayment), in the order they started
export const paymentAttemptStore = new Map<
  string,
  { cartId: string; state: PaymentAttempt['state'] }
>()

/** At sign-in, the guest's orders join the customer's history, as in commercetools. */
export function moveGuestOrdersToCustomer(
  guestSessionId: string,
  customerId: string
) {
  for (const [orderId, owner] of orderOwnerStore) {
    if (owner === guestOwner(guestSessionId)) {
      orderOwnerStore.set(orderId, customerOwner(customerId))
    }
  }
}

onSignIn(moveGuestOrdersToCustomer)

let lastOrderNumber = 0

/** Time-based like before, but unique: two orders in one millisecond get different numbers. */
export function nextOrderNumber(): string {
  lastOrderNumber = Math.max(Date.now(), lastOrderNumber + 1)
  return String(lastOrderNumber)
}

/** The same rule as commercetools: the shown number, or the id it stands in for. */
function matchesFilters(
  order: OrderResponse,
  { orderNumber, status }: GetOrdersRequest = {}
): boolean {
  return (
    (!orderNumber ||
      order.orderNumber === orderNumber ||
      order.id === orderNumber) &&
    (!status || order.orderState === status)
  )
}

function toOrderSummary(order: OrderResponse): OrderSummaryResponse {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
    orderState: order.orderState,
    grandTotal: order.grandTotal,
    currency: order.currency,
    itemCount: order.itemCount,
    deliveryTime: order.shippingInfo?.deliveryTime,
    lineItemImages: order.lineItems.flatMap((item) =>
      item.imageUrl ? [{ url: item.imageUrl, alt: item.name }] : []
    ),
  }
}

@Injectable()
export class OrderService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly sessionService: MockSessionService
  ) {
    this.logger.setContext(OrderService.name)
  }

  /** Only its owner reads an order; to anyone else it does not exist (commercetools reads it through /me). */
  async getOrder(orderId: string): Promise<OrderResponse> {
    const order = orderStore.get(orderId)
    const owner = await this.sessionService.getOwner()
    if (!order || !owner || orderOwnerStore.get(orderId) !== owner) {
      throw new NotFoundException(`Order not found: ${orderId}`)
    }
    return order
  }

  async getOrders(request?: GetOrdersRequest): Promise<OrdersResponse> {
    const offset = request?.offset ?? 0
    const limit = request?.limit ?? DEFAULT_ORDER_PAGE_SIZE
    const customerId = await this.sessionService.getCustomerId()
    const orders = customerId
      ? [...orderStore.values()]
          .filter(
            (order) =>
              orderOwnerStore.get(order.id) === customerOwner(customerId) &&
              matchesFilters(order, request)
          )
          .reverse()
      : []

    return {
      orders: orders.slice(offset, offset + limit).map(toOrderSummary),
      total: orders.length,
      offset,
      limit,
    }
  }
}
