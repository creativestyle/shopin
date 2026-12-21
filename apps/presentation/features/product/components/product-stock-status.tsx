'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { PRODUCT_STOCK_STATUS_ID } from '../product-stock'
import { type StockProduct, useProductStock } from '../hooks/use-product-stock'

const MESSAGE_KEYS = {
  inStock: undefined,
  variantOutOfStock: 'buyBox.variantOutOfStock',
  outOfStock: 'buyBox.productOutOfStock',
} as const

/** The buy box's stock message, by the stock read when the page is viewed; always mounted, so a change is announced. */
export function ProductStockStatus({
  product,
  sold,
}: {
  product: StockProduct
  sold: boolean
}) {
  const t = useTranslations('product')
  const stock = useProductStock(product)
  const key = sold ? MESSAGE_KEYS[stock] : undefined
  return (
    <p
      id={PRODUCT_STOCK_STATUS_ID}
      role='status'
      className={cn('text-sm/[1.6] font-bold text-gray-950', key && 'mt-2')}
    >
      {key && t(key)}
    </p>
  )
}
