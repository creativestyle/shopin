import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import { currencyMinorUnits } from '@core/contracts/core/currency-minor-units'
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

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** A delivery's last return day (YYYY-MM-DD, UTC): `windowDays` after the delivery. */
export function returnLastDay(deliveredAt: string, windowDays: number): string {
  return new Date(Date.parse(deliveredAt) + windowDays * DAY_MS)
    .toISOString()
    .slice(0, 10)
}

/** The window closes once its last day has ended everywhere on earth (UTC-12), so the date shown holds in any zone. */
export function returnWindowEnd(lastDay: string): Date {
  return new Date(
    Date.parse(`${lastDay}T00:00:00.000Z`) + DAY_MS + 12 * HOUR_MS
  )
}

/** A return's cost for an order in `currency`, the same the product page promises. */
export function returnCost(
  settings: ReturnsSettings,
  currency: string
): BasicPriceResponse | undefined {
  const amount = settings.cost[currency]
  return amount === undefined
    ? undefined
    : {
        regularPriceInCents: amount,
        currency,
        fractionDigits: currencyMinorUnits(currency),
      }
}

interface LineTerms extends ReturnableLineResponse {
  // Delivered in a delivery whose window is still open
  inOpenWindow: number
}

/** What one delivery brought of a line, and when its window closes (ms). */
interface Batch {
  quantity: number
  deliveredAt: number
  windowEnd: number
}

/**
 * What of a line is in an open window and not returned yet. A return comes from a closed delivery only if it was
 * made while that delivery's window was open; the rest of it came from the deliveries still open.
 */
function openReturnable(
  batches: Batch[],
  returns: { quantity: number; createdAt: string }[],
  now: number
): number {
  const inOpenWindow = batches
    .filter((b) => b.windowEnd > now)
    .reduce((sum, b) => sum + b.quantity, 0)
  // Earliest window end first: an earlier return can use it
  const closed = batches
    .filter((b) => b.windowEnd <= now)
    .map((b) => ({ ...b }))
    .sort((a, b) => a.windowEnd - b.windowEnd)
  let fromOpen = 0
  for (const item of [...returns].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  )) {
    const at = Date.parse(item.createdAt)
    let left = item.quantity
    for (const batch of closed) {
      if (left && batch.deliveredAt <= at && at < batch.windowEnd) {
        const taken = Math.min(left, batch.quantity)
        batch.quantity -= taken
        left -= taken
      }
    }
    fromOpen += left
  }
  return Math.max(0, inOpenWindow - fromOpen)
}

/** Each delivered line: what can still go back, and the last return day of its latest delivery. */
function lineTerms(
  order: OrderResponse,
  windowDays: number,
  now: Date
): LineTerms[] {
  const lines = new Map<string, { batches: Batch[]; lastDay: string }>()
  for (const delivery of order.deliveries) {
    const lastDay = returnLastDay(delivery.createdAt, windowDays)
    const batch = {
      deliveredAt: Date.parse(delivery.createdAt),
      windowEnd: returnWindowEnd(lastDay).getTime(),
    }
    for (const item of delivery.items) {
      const line = lines.get(item.lineItemId) ?? { batches: [], lastDay }
      line.batches.push({ ...batch, quantity: item.quantity })
      // ISO dates compare as strings
      if (lastDay > line.lastDay) {
        line.lastDay = lastDay
      }
      lines.set(item.lineItemId, line)
    }
  }
  return [...lines].map(([lineItemId, { batches, lastDay }]) => {
    const inOpenWindow = batches
      .filter((b) => b.windowEnd > now.getTime())
      .reduce((sum, b) => sum + b.quantity, 0)
    return {
      lineItemId,
      inOpenWindow,
      returnableQuantity: openReturnable(
        batches,
        order.returnItems.filter((item) => item.lineItemId === lineItemId),
        now.getTime()
      ),
      returnUntil: lastDay,
      windowOpen: inOpenWindow > 0,
    }
  })
}

// A platform may complete an order after delivery; its delivered lines still go back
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
  const cost = returnCost(settings, order.currency)
  if (!cost) {
    return undefined
  }
  return {
    windowDays: settings.windowDays,
    cost,
    lines: lineTerms(order, settings.windowDays, now).map(
      ({ lineItemId, returnableQuantity, returnUntil, windowOpen }) => ({
        lineItemId,
        returnableQuantity,
        returnUntil,
        windowOpen,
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
    if (!line.inOpenWindow) {
      return RETURN_WINDOW_CLOSED_CODE
    }
    if (item.quantity > line.returnableQuantity) {
      return RETURN_QUANTITY_EXCEEDED_CODE
    }
  }
  return undefined
}
