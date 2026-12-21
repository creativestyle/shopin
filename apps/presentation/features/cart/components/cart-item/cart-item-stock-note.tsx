'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

interface CartItemStockNoteProps {
  /** The line's stock when the cart asks for more of its variant (linesAboveStock); none shows nothing. */
  stock?: number
  className?: string
}

/** How many there are of a line whose variant the cart asks for more of than its stock. */
export function CartItemStockNote({
  stock,
  className,
}: CartItemStockNoteProps) {
  const t = useTranslations('cart')
  if (stock === undefined) {
    return null
  }
  return (
    <p className={cn('text-xs/[1.6] font-bold text-red-600', className)}>
      {t('item.aboveStock', { count: stock })}
    </p>
  )
}
