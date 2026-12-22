import { ConflictException, NotFoundException } from '@nestjs/common'
import type {
  DeliveryItemResponse,
  DeliveryResponse,
  OrderResponse,
  ParcelResponse,
} from '@core/contracts/order/order'
import { orderStore } from '../services/order.service'

export const SHIP_DELIVERY_COUNTS = [1, 2] as const

export type ShipDeliveryCount = (typeof SHIP_DELIVERY_COUNTS)[number]

const items = (lines: OrderResponse['lineItems']): DeliveryItemResponse[] =>
  lines.map((line) => ({ lineItemId: line.id, quantity: line.quantity }))

/** The order's items in two parts: by lines, or a single line by its quantity. */
function splitInTwo(
  lines: OrderResponse['lineItems']
): [DeliveryItemResponse[], DeliveryItemResponse[]] {
  if (lines.length >= 2) {
    const half = Math.ceil(lines.length / 2)
    return [items(lines.slice(0, half)), items(lines.slice(half))]
  }
  const [line] = lines
  if (!line || line.quantity < 2) {
    throw new ConflictException('A single item cannot go in two deliveries')
  }
  const first = Math.ceil(line.quantity / 2)
  return [
    [{ lineItemId: line.id, quantity: first }],
    [{ lineItemId: line.id, quantity: line.quantity - first }],
  ]
}

const trackedParcel = (id: string, trackingNumber: string): ParcelResponse => ({
  id,
  trackingNumber,
  carrier: 'DHL',
  trackingUrl: `https://www.dhl.com/global-en/home/tracking/tracking-parcel.html?submit=1&tracking-id=${trackingNumber}`,
})

/** One delivery to each address of an order shipped to several, with what goes there and a linked parcel. */
function deliveriesPerAddress(
  order: OrderResponse,
  createdAt: string
): DeliveryResponse[] {
  const key = order.orderNumber
  return (order.shippingSplit ?? [])
    .filter((entry) => entry.lines.length)
    .map((entry, index) => ({
      id: `${key}-d${index + 1}`,
      createdAt,
      shippingKey: entry.key,
      items: entry.lines,
      parcels: [
        trackedParcel(`${key}-p${index + 1}`, `00340434${key}${index + 1}`),
      ],
    }))
}

/**
 * Back office for tests: ships the order in one delivery, or two (the second with an unlinked and an untracked
 * parcel); an order shipped to several addresses in one delivery per address, whatever `count`.
 */
export function shipOrder(
  orderId: string,
  count: ShipDeliveryCount
): OrderResponse {
  const order = orderStore.get(orderId)
  if (!order) {
    throw new NotFoundException(`Order not found: ${orderId}`)
  }
  if (order.deliveries.length) {
    throw new ConflictException('The order has already shipped')
  }
  const createdAt = new Date().toISOString()
  const key = order.orderNumber
  const deliveries: DeliveryResponse[] = order.shippingSplit?.length
    ? deliveriesPerAddress(order, createdAt)
    : count === 1
      ? [
          {
            id: `${key}-d1`,
            createdAt,
            items: items(order.lineItems),
            parcels: [trackedParcel(`${key}-p1`, `00340434${key}`)],
          },
        ]
      : splitInTwo(order.lineItems).map((part, index) => ({
          id: `${key}-d${index + 1}`,
          createdAt,
          items: part,
          parcels:
            index === 0
              ? [trackedParcel(`${key}-p1`, `00340434${key}`)]
              : [
                  {
                    id: `${key}-p2`,
                    trackingNumber: `MC${key}`,
                    carrier: 'Mock Courier',
                  },
                  { id: `${key}-p3` },
                ],
        }))
  const shipped = { ...order, orderState: 'Shipped' as const, deliveries }
  orderStore.set(orderId, shipped)
  return shipped
}
