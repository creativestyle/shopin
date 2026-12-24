import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { PinoLogger } from 'nestjs-pino'
import { randomUUID } from 'crypto'
import type { CreateReturnRequest } from '@core/contracts/order/return'
import { DEFAULT_ORDER_PAGE_SIZE } from '@core/contracts/order/order'
import type { PaymentAttempt } from '@core/contracts/core/data-source-interfaces'
import type { KeptRefusalReason } from '@core/contracts/cart/payment-method'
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
  {
    cartId: string
    state: PaymentAttempt['state']
    refused?: KeptRefusalReason
    refunded?: boolean
  }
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

/** The number the list shows: the order's own, or its id when it has none (as commercetools). */
function matchesFilters(
  order: OrderResponse,
  { orderNumber, status, withReturns }: GetOrdersRequest = {}
): boolean {
  return (
    (!orderNumber || (order.orderNumber || order.id) === orderNumber) &&
    (!status || order.orderState === status) &&
    (!withReturns || order.returnItems.length > 0)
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

  /** The items join the order's returns as requested; the version check and the write have no `await` between. */
  async createReturn(
    orderId: string,
    version: number,
    request: CreateReturnRequest
  ): Promise<OrderResponse> {
    await this.getOrder(orderId)
    // Read again after the owner check's await, so a return written meanwhile is seen
    const order = orderStore.get(orderId)!
    if ((order.version ?? 0) !== version) {
      throw new ConflictException('The order changed')
    }
    const createdAt = new Date().toISOString()
    const returned: OrderResponse = {
      ...order,
      version: version + 1,
      returnItems: [
        ...order.returnItems,
        ...request.items.map((item) => ({
          id: `return-${randomUUID()}`,
          lineItemId: item.lineItemId,
          quantity: item.quantity,
          reason: request.reason,
          status: 'requested' as const,
          createdAt,
        })),
      ],
    }
    orderStore.set(orderId, returned)
    this.logger.info({ orderId }, 'Return requested')
    return returned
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
