import { ConflictException, NotFoundException } from '@nestjs/common'
import type { OrderResponse } from '@core/contracts/order/order'
import type { ReturnItemStatus } from '@core/contracts/order/return'
import { orderStore } from '../services/order.service'

const DAY_MS = 24 * 60 * 60 * 1000

function storedOrder(orderId: string): OrderResponse {
  const order = orderStore.get(orderId)
  if (!order) {
    throw new NotFoundException(`Order not found: ${orderId}`)
  }
  return order
}

/** Back office for tests: a shipped order arrives; `daysAgo` dates its deliveries back, e.g. past the return window. */
export function deliverOrder(orderId: string, daysAgo = 0): OrderResponse {
  const order = storedOrder(orderId)
  if (!order.deliveries.length) {
    throw new ConflictException('The order has not shipped')
  }
  const createdAt = new Date(Date.now() - daysAgo * DAY_MS).toISOString()
  const delivered: OrderResponse = {
    ...order,
    version: (order.version ?? 0) + 1,
    orderState: 'Delivered',
    deliveries: order.deliveries.map((delivery) => ({
      ...delivery,
      createdAt,
    })),
  }
  orderStore.set(orderId, delivered)
  return delivered
}

/** The statuses the back office moves a requested return to. */
export const RETURN_PROGRESS: readonly ReturnItemStatus[] = [
  'received',
  'refunded',
  'notRefunded',
]

/** Back office for tests: a returned item is received at the warehouse, then refunded or not. */
export function progressReturn(
  orderId: string,
  returnItemId: string,
  status: ReturnItemStatus
): OrderResponse {
  const order = storedOrder(orderId)
  if (!order.returnItems.some((item) => item.id === returnItemId)) {
    throw new NotFoundException(`Return item not found: ${returnItemId}`)
  }
  const progressed: OrderResponse = {
    ...order,
    version: (order.version ?? 0) + 1,
    returnItems: order.returnItems.map((item) =>
      item.id === returnItemId ? { ...item, status } : item
    ),
  }
  orderStore.set(orderId, progressed)
  return progressed
}
