import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import type { OrderResponse } from '@core/contracts/order/order'
import {
  RETURN_NOT_DELIVERED_CODE,
  RETURN_QUANTITY_EXCEEDED_CODE,
  RETURN_WINDOW_CLOSED_CODE,
  type CreateReturnRequest,
  type ReturnErrorCode,
  type ReturnOptionsResponse,
  type ReturnsSettings,
  type ReturnableLineResponse,
} from '@core/contracts/order/return'

const DAY_MS = 24 * 60 * 60 * 1000

/** The moment a delivery's return window closes: `windowDays` after the delivery. */
export function returnWindowEnd(deliveredAt: string, windowDays: number): Date {
  return new Date(Date.parse(deliveredAt) + windowDays * DAY_MS)
}

/** A return's cost for an order in `currency` shipped to `country`: the country's own, else the currency's. */
export function returnCost(
  settings: ReturnsSettings,
  currency: string,
  country?: string
): BasicPriceResponse | undefined {
  const byCountry = country ? settings.costByCountry?.[country] : undefined
  const amount = byCountry ? byCountry.amount : settings.cost[currency]
  if (amount === undefined) {
    return undefined
  }
  return {
    regularPriceInCents: amount,
    currency: byCountry ? byCountry.currency : currency,
  }
}

interface LineTerms extends ReturnableLineResponse {
  // Delivered in a delivery whose window is still open
  inWindow: number
}

/** Each delivered line: delivered minus already returned, of what came in a delivery whose window is open. */
function lineTerms(
  order: OrderResponse,
  windowDays: number,
  now: Date
): LineTerms[] {
  const returned = new Map<string, number>()
  for (const item of order.returnItems) {
    returned.set(
      item.lineItemId,
      (returned.get(item.lineItemId) ?? 0) + item.quantity
    )
  }
  const lines = new Map<
    string,
    { delivered: number; inWindow: number; until: Date }
  >()
  for (const delivery of order.deliveries) {
    const until = returnWindowEnd(delivery.createdAt, windowDays)
    const open = until.getTime() > now.getTime()
    for (const item of delivery.items) {
      const line = lines.get(item.lineItemId) ?? {
        delivered: 0,
        inWindow: 0,
        until,
      }
      line.delivered += item.quantity
      line.inWindow += open ? item.quantity : 0
      if (until > line.until) {
        line.until = until
      }
      lines.set(item.lineItemId, line)
    }
  }
  return [...lines].map(([lineItemId, { delivered, inWindow, until }]) => ({
    lineItemId,
    inWindow,
    // What came back may have come from a delivery whose window has closed since
    returnableQuantity: Math.max(
      0,
      Math.min(delivered - (returned.get(lineItemId) ?? 0), inWindow)
    ),
    returnUntil: until.toISOString(),
  }))
}

// Complete comes after delivery on commercetools; its delivered lines still go back
const RETURNABLE_STATES: OrderResponse['orderState'][] = [
  'Delivered',
  'Complete',
]

const isReturnable = (order: OrderResponse) =>
  RETURNABLE_STATES.includes(order.orderState)

/** A delivered order's return terms, or none while returns are off or the order cannot be returned. */
export function returnOptions(
  order: OrderResponse,
  settings: ReturnsSettings | undefined,
  now: Date
): ReturnOptionsResponse | undefined {
  if (!settings?.enabled || !isReturnable(order)) {
    return undefined
  }
  const cost = returnCost(
    settings,
    order.currency,
    order.shippingAddress?.country
  )
  if (!cost) {
    return undefined
  }
  return {
    windowDays: settings.windowDays,
    cost,
    lines: lineTerms(order, settings.windowDays, now).map(
      ({ lineItemId, returnableQuantity, returnUntil }) => ({
        lineItemId,
        returnableQuantity,
        returnUntil,
      })
    ),
  }
}

/** Why the return cannot be made, or undefined when every item can go back in that quantity. */
export function checkReturn(
  order: OrderResponse,
  request: CreateReturnRequest,
  windowDays: number,
  now: Date
): ReturnErrorCode | undefined {
  if (!isReturnable(order)) {
    return RETURN_NOT_DELIVERED_CODE
  }
  const lines = lineTerms(order, windowDays, now)
  for (const item of request.items) {
    const line = lines.find((l) => l.lineItemId === item.lineItemId)
    if (!line) {
      return RETURN_NOT_DELIVERED_CODE
    }
    if (!line.inWindow) {
      return RETURN_WINDOW_CLOSED_CODE
    }
    if (item.quantity > line.returnableQuantity) {
      return RETURN_QUANTITY_EXCEEDED_CODE
    }
  }
  return undefined
}
