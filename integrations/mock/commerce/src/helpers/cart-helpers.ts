import { NotFoundException } from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import { createShopinPrice } from '../generators/shopin-cart'
import { tieredUnitPriceInCents } from '../generators/shopin-currency-prices'

/** The cart with these lines, each at the unit price its quantity reaches, and the totals they sum to. */
export function withLineItems(
  cart: CartResponse,
  lines: LineItemResponse[]
): CartResponse {
  const lineItems = lines.map((line) => {
    const { currency, regularPriceInCents } = line.price
    const unitPrice =
      tieredUnitPriceInCents(line.productSlug, currency, line.quantity) ??
      regularPriceInCents
    return { ...line, price: { ...line.price, regularPriceInCents: unitPrice } }
  })
  const sum = (value: (line: LineItemResponse) => number) =>
    lineItems.reduce((total, line) => total + value(line), 0)
  const subtotal = createShopinPrice(
    sum((line) => line.price.regularPriceInCents * line.quantity),
    cart.currency
  )
  return {
    ...cart,
    lineItems,
    subtotal,
    grandTotal: computeGrandTotal({ ...cart, subtotal }),
    itemCount: sum((line) => line.quantity),
  }
}

/** The cart's shipping: its one method, or each address's method of a split once. */
export function shippingInCents(
  cart: Pick<CartResponse, 'shippingInfo' | 'shippingSplit'>
): number {
  if (cart.shippingSplit?.length) {
    return cart.shippingSplit.reduce(
      (sum, { shippingInfo }) =>
        sum + (shippingInfo?.price.regularPriceInCents ?? 0),
      0
    )
  }
  return cart.shippingInfo?.price.regularPriceInCents ?? 0
}

/** Subtotal plus shipping, minus every discount (on the items, on shipping and on the total). */
export function computeGrandTotal(
  cart: Pick<
    CartResponse,
    | 'subtotal'
    | 'discountAmount'
    | 'shippingInfo'
    | 'shippingSplit'
    | 'currency'
  >
): CartResponse['grandTotal'] {
  const discountedSubtotal =
    cart.subtotal.regularPriceInCents -
    (cart.discountAmount?.regularPriceInCents ?? 0)
  return createShopinPrice(
    discountedSubtotal + shippingInCents(cart),
    cart.currency
  )
}

/** The split after a line's quantity changed: an address holds no more than the line has left, the last ones give up first. */
export function fitShippingSplit(
  shippingSplit: CartResponse['shippingSplit'],
  lineItemId: string,
  quantity: number
): CartResponse['shippingSplit'] {
  let left = quantity
  return shippingSplit?.map((entry) => ({
    ...entry,
    lines: entry.lines.flatMap((line) => {
      if (line.lineItemId !== lineItemId) {
        return [line]
      }
      const kept = Math.min(line.quantity, left)
      left -= kept
      return kept > 0 ? [{ ...line, quantity: kept }] : []
    }),
  }))
}

export function findLineItem(
  cart: CartResponse,
  lineItemId: string
): LineItemResponse {
  const lineItem = cart.lineItems.find((item) => item.id === lineItemId)
  if (!lineItem) {
    throw new NotFoundException(`Line item not found: ${lineItemId}`)
  }
  return lineItem
}
