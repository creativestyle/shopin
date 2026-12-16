'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatPriceWithPrefix } from '@/lib/price-formatter'
import { useFreeShippingThreshold } from '../../hooks/use-free-shipping-threshold'
import { cn } from '@/lib/utils'
import { FreeShippingThreshold } from './free-shipping-threshold'

interface DeliveryMethodLabelProps {
  name: string
  deliveryTime?: string
  priceInCents: number
  // Full price before a shipping discount, shown struck through
  originalPriceInCents?: number
  currency: string
  fractionDigits?: number
  freeAboveInCents?: number
  freeAboveCurrency?: string
  freeAboveFractionDigits?: number
  className?: string
  variant?: 'item' | 'preview'
}

export function DeliveryMethodLabel({
  name,
  deliveryTime,
  priceInCents,
  originalPriceInCents,
  currency,
  fractionDigits,
  freeAboveInCents,
  freeAboveCurrency,
  freeAboveFractionDigits,
  className,
  variant = 'item',
}: DeliveryMethodLabelProps) {
  const locale = useLocale()
  const t = useTranslations('checkout.deliveryMethod')
  const tCommon = useTranslations('common')

  const { isFree, hasFreeShippingThreshold } = useFreeShippingThreshold({
    priceInCents,
    freeAboveInCents,
  })

  const formatPrice = (amount: number) =>
    `+${formatPriceWithPrefix(amount, locale, { currency, fractionDigits })}`
  const priceText = isFree ? t('free') : formatPrice(priceInCents)
  const isReduced =
    originalPriceInCents !== undefined && originalPriceInCents > priceInCents

  const isPreview = variant === 'preview'
  // The preview card is at 75% opacity on gray-50, where gray-500 falls to 3:1
  const secondaryText = isPreview ? 'text-gray-700' : 'text-gray-500'

  return (
    <div
      className={cn(
        'flex flex-col gap-1',
        {
          'flex-1 cursor-pointer': !isPreview,
        },
        className
      )}
    >
      <div
        className={cn('flex flex-col gap-1', {
          'lg:flex-row lg:items-center lg:justify-between lg:gap-3': !isPreview,
        })}
      >
        <span className='text-sm/[1.6] text-gray-700'>{name}</span>
        <span
          className={cn({
            'text-sm font-medium text-gray-700': isPreview,
            'shrink-0 text-base/[1.6] font-bold text-nowrap text-gray-950':
              !isPreview,
          })}
        >
          {isReduced ? (
            <>
              <del className={cn('mr-1 font-normal', secondaryText)}>
                <span className='sr-only'>{`${tCommon('originalPrice')} `}</span>
                {formatPrice(originalPriceInCents)}
              </del>
              <ins className='no-underline'>
                <span className='sr-only'>{`${tCommon('reducedPrice')} `}</span>
                {priceText}
              </ins>
            </>
          ) : (
            priceText
          )}
        </span>
      </div>
      {deliveryTime && (
        <span className={cn('text-xs/[1.6]', secondaryText)}>
          {t('deliveryTime', { time: deliveryTime })}
        </span>
      )}
      {hasFreeShippingThreshold && freeAboveInCents && freeAboveCurrency && (
        <FreeShippingThreshold
          amountInCents={freeAboveInCents}
          currency={freeAboveCurrency}
          fractionDigits={freeAboveFractionDigits}
          className={cn('text-xs/[1.6]', secondaryText)}
        />
      )}
    </div>
  )
}
