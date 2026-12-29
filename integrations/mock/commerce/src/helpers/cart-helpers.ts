import { NotFoundException } from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import { createShopinPrice } from '../generators/shopin-cart'

export function recalculateCartTotals(
  cart: CartResponse,
  priceDiff: number,
  quantityDiff: number
): Pick<CartResponse, 'subtotal' | 'grandTotal' | 'itemCount'> {
  const subtotal = createShopinPrice(
    cart.subtotal.regularPriceInCents + priceDiff,
    cart.currency
  )

  return {
    subtotal,
    grandTotal: computeGrandTotal({ ...cart, subtotal }),
    itemCount: cart.itemCount + quantityDiff,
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
): { lineItem: LineItemResponse; index: number } {
  const index = cart.lineItems.findIndex((item) => item.id === lineItemId)
  if (index === -1) {
    throw new NotFoundException(`Line item not found: ${lineItemId}`)
  }
  return { lineItem: cart.lineItems[index], index }
}
