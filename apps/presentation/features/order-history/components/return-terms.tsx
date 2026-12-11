import { type FC } from 'react'
import { useTranslations } from 'next-intl'
import type { ReturnOptionsResponse } from '@core/contracts/order/return'
import { formatPriceWithPrefix } from '@/lib/price-formatter'
import { cn } from '@/lib/utils'

/** The order's return window and what a return costs, as shown before the customer submits. */
export const ReturnTerms: FC<{
  returnOptions: ReturnOptionsResponse
  locale: string
  className?: string
}> = ({ returnOptions: { windowDays, cost }, locale, className }) => {
  const t = useTranslations('orderHistory.returns')
  const amount = cost.discountedPriceInCents ?? cost.regularPriceInCents

  return (
    <p className={cn('text-sm text-gray-600', className)}>
      {t('window', { days: windowDays })}
      {' · '}
      {t('cost', {
        cost: amount
          ? formatPriceWithPrefix(amount, locale, {
              currency: cost.currency,
              fractionDigits: cost.fractionDigits,
            })
          : t('free'),
      })}
    </p>
  )
}
