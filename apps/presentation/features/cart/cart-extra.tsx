'use client'

import type { CartResponse } from '@core/contracts/cart/cart'

/**
 * The shop's own part of the cart page, under the line items: replace this body to show or collect the cart's
 * fields (`cart.fields`, saved with `useSetCartFields`). SHOPin renders nothing here.
 */
export function CartExtra(_props: { cart: CartResponse }) {
  return null
}
