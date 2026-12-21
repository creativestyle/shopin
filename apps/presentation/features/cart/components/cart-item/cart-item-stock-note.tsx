'use client'

import { useTranslations } from 'next-intl'
import { isAboveStock, type LineItemResponse } from '@core/contracts/cart/cart'
import { cn } from '@/lib/utils'

interface CartItemStockNoteProps {
  item: LineItemResponse
  className?: string
}

/** How many there are of a line that asks for more than its stock; nothing for any other line. */
export function CartItemStockNote({ item, className }: CartItemStockNoteProps) {
  const t = useTranslations('cart')
  if (!isAboveStock(item)) {
    return null
  }
  return (
    <p className={cn('text-xs/[1.6] font-bold text-red-600', className)}>
      {t('item.aboveStock', { count: item.maxQuantity })}
    </p>
  )
}
