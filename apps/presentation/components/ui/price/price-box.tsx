import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { DecoratedPrice } from './decorated-price'
import { FormattedPrice } from './formatted-price'
import type { DetailedPriceResponse } from '@core/contracts/core/detailed-price'

const priceBoxVariants = cva('flex flex-row items-start whitespace-nowrap', {
  variants: {
    size: {
      small: 'text-base/none',
      medium: 'text-base/none',
      large: 'text-xl/none',
    },
    variant: {
      regular: 'text-green-500',
      discount: 'text-blue-500',
      disabled: 'text-gray-500',
    },
  },
  defaultVariants: {
    size: 'medium',
    variant: 'regular',
  },
})

function PriceBox({
  className,
  size,
  price,
  disabled = false,
  header,
  footer,
  recommendedRetailPriceLabel,
  omnibusPriceLabel,
  omnibusInline = false,
  priceClassName,
  originalPriceClassName,
  locale,
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof priceBoxVariants> & {
    price: DetailedPriceResponse
    disabled?: boolean
    header?: string
    footer?: string
    recommendedRetailPriceLabel?: string
    omnibusPriceLabel?: string
    /** Stack the prices and the omnibus price below lg, one row from lg. */
    omnibusInline?: boolean
    priceClassName?: string
    originalPriceClassName?: string
    locale: string
  }) {
  // A discount to 0 (free) is still a discount: compare with undefined, not truthiness.
  const hasDiscount = price.discountedPriceInCents !== undefined
  const variant = disabled ? 'disabled' : hasDiscount ? 'discount' : 'regular'
  const omnibusPrice =
    hasDiscount &&
    price.omnibusPriceInCents !== undefined &&
    omnibusPriceLabel ? (
      <FormattedPrice
        value={price.omnibusPriceInCents}
        currency={price.currency}
        fractionDigits={price.fractionDigits}
        prefix={omnibusPriceLabel}
        locale={locale}
        className={cn('text-xs/[1.6]', omnibusInline ? 'font-normal' : 'mt-1')}
        {...(omnibusInline && { prefixClassName: 'block lg:inline' })}
      />
    ) : null

  return (
    <div>
      <div
        className={cn(
          priceBoxVariants({ size, variant, className }),
          'flex items-center gap-2',
          omnibusInline &&
            'flex-col items-center gap-0 whitespace-normal lg:flex-row lg:flex-wrap lg:items-baseline lg:justify-center lg:gap-x-2'
        )}
        {...props}
      >
        {header && <span className='font-bold italic'>{header}</span>}

        {price.regularUnitPriceInCents && (
          <FormattedPrice
            regularUnitPrice={price.regularUnitPriceInCents}
            currency={price.currency}
            fractionDigits={price.fractionDigits}
            unit={price.unit}
            locale={locale}
            className={cn(
              {
                'mt-1': size === 'small',
                'mt-1.5': size !== 'small',
              },
              'text-xs/[1.6]'
            )}
          />
        )}

        <DecoratedPrice
          price={price.discountedPriceInCents ?? price.regularPriceInCents}
          currency={price.currency}
          fractionDigits={price.fractionDigits}
          variant={variant}
          size={size}
          locale={locale}
          {...(hasDiscount && {
            originalPrice: price.regularPriceInCents,
          })}
          taxNote={footer}
          className={priceClassName}
          originalPriceClassName={originalPriceClassName}
          {...(omnibusInline && {
            wrapperClassName:
              'flex-col items-center gap-0 lg:flex-row lg:items-baseline lg:justify-center lg:gap-x-2',
          })}
        />

        {footer && <span className='sr-only text-gray-900'>{footer}</span>}

        {omnibusInline && omnibusPrice}
      </div>

      {!omnibusInline && omnibusPrice}

      {price.recommendedRetailPriceInCents !== undefined &&
        recommendedRetailPriceLabel && (
          <FormattedPrice
            value={price.recommendedRetailPriceInCents}
            currency={price.currency}
            fractionDigits={price.fractionDigits}
            prefix={`${recommendedRetailPriceLabel}`}
            locale={locale}
            className='mt-1 text-xs/[1.6]'
          />
        )}
    </div>
  )
}

export { PriceBox, priceBoxVariants }
