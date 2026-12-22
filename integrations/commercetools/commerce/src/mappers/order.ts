import {
  type GetOrdersRequest,
  type OrderResponse,
  type OrderSummaryResponse,
  type OrdersResponse,
  type OrderState,
  OrderStateSchema,
} from '@core/contracts/order/order'
import type { OrderApiResponse, OrdersListApiResponse } from '../schemas/order'
import { mapCartToResponse } from './cart'
import { mapDeliveries } from './delivery'
import { mapReturnItems } from './return'
import { getLocalizedString } from '../helpers/get-localized-string'
import type { LocalizedStringApiResponse } from '../schemas/localized-string'
import { SHIPPING_METHOD_DELIVERY_TIME_FIELD } from '../schemas/shipping-method-custom'
import { createBasicPrice } from '../helpers/create-basic-price'

/**
 * Derives a composite display status from Commercetools orderState + shipmentState.
 *
 * Commercetools splits order lifecycle into separate fields:
 *  - orderState:    Open | Confirmed | Complete | Cancelled
 *  - shipmentState: Shipped | Delivered | Ready | Pending | Delayed | Partial | Backorder
 *
 * We combine them into a single OrderState for display purposes.
 */
export function deriveOrderState(
  orderState: string | undefined,
  shipmentState: string | undefined
): OrderState {
  if (orderState === 'Cancelled') {
    return OrderStateSchema.enum.Cancelled
  }

  if (orderState === 'Complete') {
    return OrderStateSchema.enum.Complete
  }

  if (shipmentState === 'Delivered') {
    return OrderStateSchema.enum.Delivered
  }

  if (shipmentState === 'Shipped') {
    return OrderStateSchema.enum.Shipped
  }

  if (orderState === 'Confirmed') {
    return OrderStateSchema.enum.Processing
  }

  return OrderStateSchema.enum.Open
}

type FieldCondition = { in?: string[]; notIn?: string[] }

/** The platform states each shown state comes from; keep in step with `deriveOrderState`. */
export type OrderStateCondition = {
  orderState: FieldCondition
  shipmentState?: FieldCondition
}

const NOT_YET_SHIPPED: FieldCondition = { notIn: ['Shipped', 'Delivered'] }
const NOT_CLOSED: FieldCondition = { notIn: ['Cancelled', 'Complete'] }

// null: commercetools never shows this state
export const ORDER_STATE_CONDITIONS: Record<
  OrderState,
  OrderStateCondition | null
> = {
  Cancelled: { orderState: { in: ['Cancelled'] } },
  Complete: { orderState: { in: ['Complete'] } },
  Delivered: { orderState: NOT_CLOSED, shipmentState: { in: ['Delivered'] } },
  Shipped: { orderState: NOT_CLOSED, shipmentState: { in: ['Shipped'] } },
  Processing: {
    orderState: { in: ['Confirmed'] },
    shipmentState: NOT_YET_SHIPPED,
  },
  Open: { orderState: { in: ['Open'] }, shipmentState: NOT_YET_SHIPPED },
  Confirmed: null,
}

const list = (values: string[]) =>
  values.map((v) => JSON.stringify(v)).join(', ')

function fieldPredicate(
  field: string,
  { in: included, notIn }: FieldCondition,
  // An order without the field counts as not in any list
  optional: boolean
): string {
  const parts = [
    included && `${field} in (${list(included)})`,
    notIn &&
      (optional
        ? `(${field} is not defined or ${field} not in (${list(notIn)}))`
        : `${field} not in (${list(notIn)})`),
  ]
  return parts.filter(Boolean).join(' and ')
}

export function orderStatePredicate(condition: OrderStateCondition): string {
  return [
    fieldPredicate('orderState', condition.orderState, false),
    condition.shipmentState &&
      fieldPredicate('shipmentState', condition.shipmentState, true),
  ]
    .filter(Boolean)
    .join(' and ')
}

// commercetools refuses an `id` predicate with anything but a UUID
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The `where` for the shopper's order list: undefined without a filter, null when nothing can match. The order
 * number matches the id of an order without a number, which the list shows in its place.
 */
export function ordersWhere({
  orderNumber,
  status,
  withReturns,
}: GetOrdersRequest = {}): string | undefined | null {
  const parts: string[] = []
  if (orderNumber) {
    const value = JSON.stringify(orderNumber)
    // Ids are lower case
    const id = JSON.stringify(orderNumber.toLowerCase())
    parts.push(
      UUID.test(orderNumber)
        ? `(orderNumber = ${value} or (orderNumber is not defined and id = ${id}))`
        : `orderNumber = ${value}`
    )
  }
  if (status) {
    const condition = ORDER_STATE_CONDITIONS[status]
    if (!condition) {
      return null
    }
    parts.push(`(${orderStatePredicate(condition)})`)
  }
  // Line items only: returns of custom lines are not mapped, so such an order would list no returned item
  if (withReturns) {
    parts.push('returnInfo(items(lineItemId is defined))')
  }
  return parts.length ? parts.join(' and ') : undefined
}

/** The platform's own states behind `orderState`, those the order has. */
function providerStatus({
  orderState,
  shipmentState,
  paymentState,
}: OrderApiResponse): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ orderState, shipmentState, paymentState }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined
    )
  )
}

/**
 * Maps Commercetools order (which has the same structure as cart) to OrderResponse
 * Reuses mapCartToResponse and adds order-specific fields
 */
export function mapOrderToResponse(
  order: OrderApiResponse,
  language: string
): OrderResponse {
  // Reuse cart mapper to get all the common fields (including shippingInfo)
  const cartResponse = mapCartToResponse(order, language)

  // Use orderNumber if provided, otherwise fall back to id
  const orderNumber = order.orderNumber || order.id

  // Extract email from billing address (or shipping address as fallback)
  const email =
    order.billingAddress?.email || order.shippingAddress?.email || undefined

  const lineItemIds = new Set(cartResponse.lineItems.map((line) => line.id))

  // Convert CartResponse to OrderResponse by adding order-specific fields
  return {
    ...cartResponse,
    orderNumber,
    createdAt: order.createdAt,
    orderState: deriveOrderState(order.orderState, order.shipmentState),
    providerStatus: providerStatus(order),
    email,
    deliveries: orderDeliveries(
      order,
      lineItemIds,
      new Set(cartResponse.shippingSplit?.map(({ key }) => key))
    ),
    returnItems: mapReturnItems(order.returnInfo, lineItemIds),
  }
}

/** The deliveries of every method in the order they were made, each keyed by its address when it is in the split. */
function orderDeliveries(
  order: OrderApiResponse,
  lineItemIds: ReadonlySet<string>,
  splitKeys: ReadonlySet<string>
) {
  return [
    ...mapDeliveries(order.shippingInfo?.deliveries, lineItemIds),
    ...(order.shipping ?? []).flatMap(({ shippingKey, shippingInfo }) =>
      mapDeliveries(
        shippingInfo?.deliveries,
        lineItemIds,
        splitKeys.has(shippingKey) ? shippingKey : undefined
      )
    ),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/**
 * Maps Commercetools order to lightweight summary for list view
 */
export function mapOrderToSummary(
  order: OrderApiResponse,
  language: string
): OrderSummaryResponse {
  const orderNumber = order.orderNumber || order.id
  const currency = order.totalPrice.currencyCode
  const grandTotalCents =
    order.taxedPrice?.totalGross.centAmount ?? order.totalPrice.centAmount

  // Calculate item count directly from raw line items
  const itemCount = (order.lineItems ?? []).reduce(
    (sum, li) => sum + li.quantity,
    0
  )

  // Collect one image per line item for preview
  const lineItemImages = (order.lineItems ?? [])
    .map((li) => {
      const image = li.variant?.images?.[0]

      if (!image) {
        return null
      }

      return {
        url: image.url,
        alt:
          getLocalizedString(
            li.name as LocalizedStringApiResponse | undefined,
            language
          ) || undefined,
      }
    })
    .filter(
      (img): img is { url: string; alt: string | undefined } => img !== null
    )

  return {
    id: order.id,
    orderNumber,
    createdAt: order.createdAt,
    orderState: deriveOrderState(order.orderState, order.shipmentState),
    grandTotal: createBasicPrice(grandTotalCents, {
      currency,
      fractionDigits: order.totalPrice.fractionDigits,
    })!,
    currency,
    itemCount,
    // A Multiple order: its first method's
    deliveryTime: getLocalizedString(
      (order.shippingInfo ?? order.shipping?.[0]?.shippingInfo)?.shippingMethod
        ?.obj?.custom?.fields?.[SHIPPING_METHOD_DELIVERY_TIME_FIELD],
      language
    ),
    lineItemImages,
  }
}

/**
 * Maps Commercetools orders list to OrdersResponse
 */
export function mapOrdersToResponse(
  ordersListResponse: OrdersListApiResponse,
  language: string,
  pagination: { total: number; offset: number; limit: number }
): OrdersResponse {
  return {
    orders: ordersListResponse.results.map((order) =>
      mapOrderToSummary(order, language)
    ),
    total: pagination.total,
    offset: pagination.offset,
    limit: pagination.limit,
  }
}
