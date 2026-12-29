import { NotFoundException } from '@nestjs/common'
import { cartStore } from '../services/cart.service'

/** Carts whose order is refused for a missing price. */
export const cartsMissingPrice = new Set<string>()

/** Back office for tests: a price of the cart is gone once its payment started, so its order is refused. */
export function removeCartPrice(cartId: string): void {
  if (!cartStore.has(cartId)) {
    throw new NotFoundException(`Cart not found: ${cartId}`)
  }
  cartsMissingPrice.add(cartId)
}
