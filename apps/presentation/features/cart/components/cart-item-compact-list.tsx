'use client'

import {
  linesAboveStock,
  type LineItemResponse,
} from '@core/contracts/cart/cart'
import { CartItemCompact } from './cart-item/cart-item-compact'

interface CartItemCompactListProps {
  items: LineItemResponse[]
  /** Number of items to show before expanding. Omit to show all. */
  visibleCount?: number
  /** Controlled expand state. Defaults to true (show all). */
  isExpanded?: boolean
  /** The first line expanding reveals; it takes focus from code only. */
  firstRevealedRef?: React.Ref<HTMLDivElement>
}

export function CartItemCompactList({
  items,
  visibleCount,
  isExpanded = true,
  firstRevealedRef,
}: CartItemCompactListProps) {
  const hasLimit = visibleCount !== undefined && visibleCount < items.length
  const visibleItems =
    hasLimit && !isExpanded ? items.slice(0, visibleCount) : items
  const isCollapsed = hasLimit && !isExpanded
  // Over every line, shown or not: lines of one variant count together
  const aboveStock = linesAboveStock(items)

  return (
    <div>
      {visibleItems.map((item, index) => (
        <div
          key={item.id}
          {...(index === visibleCount && {
            ref: firstRevealedRef,
            tabIndex: -1,
          })}
        >
          <CartItemCompact
            item={item}
            stock={aboveStock.get(item.id)}
            preview
            isLast={isCollapsed && index === visibleItems.length - 1}
          />
        </div>
      ))}
    </div>
  )
}
