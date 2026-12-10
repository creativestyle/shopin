import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import type { ReorderLeftOutLine } from '@core/contracts/order/order'
import type { VariantSaleStatus } from '@core/contracts/product/variant-sale-status'

export type ReorderLine = Pick<
  LineItemResponse,
  'productId' | 'variantId' | 'quantity' | 'name'
>

/** Each planned line keeps its position in the order */
export interface ReorderPlan {
  toAdd: (ReorderLine & { index: number })[]
  leftOut: (ReorderLeftOutLine & { index: number })[]
}

/** Splits an order's lines by sale status (in line order); a line to add keeps its variant, quantity capped per line. */
export function planReorder(
  lines: ReorderLine[],
  statuses: VariantSaleStatus[]
): ReorderPlan {
  const plan: ReorderPlan = { toAdd: [], leftOut: [] }
  lines.forEach(({ productId, variantId, quantity, name }, index) => {
    const status = statuses[index]
    if (!status?.sold) {
      plan.leftOut.push({ name, reason: 'not-sold', index })
    } else if (status.availableQuantity === 0) {
      plan.leftOut.push({ name, reason: 'out-of-stock', index })
    } else {
      plan.toAdd.push({
        productId,
        variantId,
        quantity: Math.min(quantity, CART_LINE_ITEM_MAX_QUANTITY),
        name,
        index,
      })
    }
  })
  return plan
}
