import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import type { ReorderLeftOutLine } from '@core/contracts/order/order'
import type { VariantSaleStatus } from '@core/contracts/product/variant-sale-status'

export type ReorderLine = Pick<
  LineItemResponse,
  'productId' | 'variantId' | 'quantity' | 'name' | 'isGift'
>

export type CartLine = Pick<
  LineItemResponse,
  'productId' | 'variantId' | 'quantity' | 'isGift'
>

/** Each planned line keeps its position in the order */
export interface ReorderPlan {
  toAdd: (Omit<ReorderLine, 'isGift'> & { index: number })[]
  leftOut: (ReorderLeftOutLine & { index: number })[]
}

const variantKey = ({ productId, variantId }: CartLine) =>
  JSON.stringify([productId, variantId ?? null])

/** Splits an order's lines by sale status (in line order); a quantity its cart line cannot fully take is reported. */
export function planReorder(
  lines: ReorderLine[],
  statuses: VariantSaleStatus[],
  cartLines: CartLine[] = []
): ReorderPlan {
  const taken = new Map<string, number>()
  for (const line of cartLines) {
    if (!line.isGift) {
      const key = variantKey(line)
      taken.set(key, (taken.get(key) ?? 0) + line.quantity)
    }
  }

  const plan: ReorderPlan = { toAdd: [], leftOut: [] }
  lines.forEach((line, index) => {
    const { productId, variantId, quantity, name, isGift } = line
    const status = statuses[index]
    // The discount adds its gift again if it still applies
    if (isGift) {
      return
    }
    if (!status?.sold) {
      plan.leftOut.push({ name, reason: 'not-sold', index })
      return
    }
    if (status.availableQuantity === 0) {
      plan.leftOut.push({ name, reason: 'out-of-stock', index })
      return
    }
    const key = variantKey(line)
    const room = CART_LINE_ITEM_MAX_QUANTITY - (taken.get(key) ?? 0)
    if (quantity > room) {
      plan.leftOut.push({ name, reason: 'quantity-limit', index })
    }
    if (room <= 0) {
      return
    }
    const added = Math.min(quantity, room)
    taken.set(key, (taken.get(key) ?? 0) + added)
    plan.toAdd.push({ productId, variantId, quantity: added, name, index })
  })
  return plan
}
