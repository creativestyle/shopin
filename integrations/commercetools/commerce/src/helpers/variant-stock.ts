import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'

/** A variant's stock without a supply channel; undefined when it has no inventory entry (no stock tracked). */
export function variantStock(variant?: {
  availability?: { availableQuantity?: number }
}): number | undefined {
  const availableQuantity = variant?.availability?.availableQuantity
  return availableQuantity === undefined
    ? undefined
    : Math.max(0, availableQuantity)
}

/** A stock level as shoppers may see it: never more than the per-line cap, so raw stock levels stay hidden. */
export function toMaxQuantity(availableQuantity: number): number {
  return Math.min(Math.max(0, availableQuantity), CART_LINE_ITEM_MAX_QUANTITY)
}
