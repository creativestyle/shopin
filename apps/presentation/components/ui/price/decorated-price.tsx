import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { formatPriceWithPrefix } from '@/lib/price-formatter'

const variants = cva('inline-flex items-baseline font-normal', {
  variants: {
    variant: {
      regular: 'text-gray-900',
      discount: 'text-primary',
      disabled: 'text-gray-600',
    },
    size: {
      small: 'text-xl/[1.1]',
      medium: 'text-2xl/[1.1]',
      large: 'text-3xl/[1.1]',
    },
  },
  defaultVariants: {
    variant: 'regular',
    size: 'medium',
  },
})

function DecoratedPrice({
  className,
  wrapperClassName,
  originalPriceClassName,
  price,
  variant,
  size,
  currency,
  fractionDigits,
  originalPrice,
  taxNote,
  locale,
  stacked = false,
  ...props
}: React.ComponentProps<'span'> &
  VariantProps<typeof variants> & {
    price: number
    currency: string
    fractionDigits?: number
    originalPrice?: number
    taxNote?: string
    locale: string
    /** Stack the original and discounted prices vertically instead of inline. */
    stacked?: boolean
    /** Escape hatch to override the wrapper layout. */
    wrapperClassName?: string
    originalPriceClassName?: string
  }) {
  const t = useTranslations('common')
  const formattedPrice = formatPriceWithPrefix(price, locale, {
    currency,
    fractionDigits,
  })

  return (
    <div
      className={cn(
        'flex justify-end',
        stacked ? 'flex-col items-end gap-0' : 'flex-wrap items-baseline gap-1',
        wrapperClassName
      )}
    >
      {/* Most screen readers skip del/ins, so hidden labels name each price */}
      {originalPrice !== undefined && (
        <del
          className={cn(
            'text-right text-sm/[1.6] text-gray-600 line-through',
            originalPriceClassName
          )}
        >
          <span className='sr-only'>{`${t('originalPrice')} `}</span>
          {formatPriceWithPrefix(originalPrice, locale, {
            currency,
            fractionDigits,
          })}
        </del>
      )}
      <span
        className={cn(variants({ variant, size, className }), 'text-right')}
        {...props}
      >
        {/* data carries the amount in minor units, for code that compares prices */}
        {originalPrice !== undefined ? (
          <ins className='no-underline'>
            <span className='sr-only'>{`${t('reducedPrice')} `}</span>
            <data value={price}>{formattedPrice}</data>
          </ins>
        ) : (
          <data value={price}>{formattedPrice}</data>
        )}
      </span>
      {taxNote && (
        <span className='text-sm/[1.6] text-gray-600'>{taxNote}</span>
      )}
    </div>
  )
}

export { DecoratedPrice, variants }
