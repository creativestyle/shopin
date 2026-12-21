import { type FC, type ReactNode, useId } from 'react'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import { splitShippingPrice } from '@core/contracts/cart/shipping-split'
import { FormattedPrice } from '@/components/ui/price/formatted-price'
import { DecoratedPrice } from '@/components/ui/price/decorated-price'
import { summaryDiscounts } from '@/features/cart/cart-summary-discounts'
import { cn } from '@/lib/utils'

interface OrderDetailSummaryProps {
  order: OrderResponse
  locale: string
  className?: string
}

const Row: FC<{
  label: ReactNode
  cents: number
  // Shown struck through before cents
  originalCents?: number
  fractionDigits?: number
  currency: string
  locale: string
  className?: string
}> = ({
  label,
  cents,
  originalCents,
  fractionDigits,
  currency,
  locale,
  className,
}) => (
  <div className={cn('flex justify-between gap-4 text-sm', className)}>
    <dt className='min-w-0 break-words'>{label}</dt>
    <dd className='shrink-0'>
      {originalCents === undefined ? (
        <FormattedPrice
          value={cents}
          currency={currency}
          fractionDigits={fractionDigits}
          locale={locale}
          className='text-inherit'
        />
      ) : (
        <DecoratedPrice
          price={cents}
          originalPrice={originalCents}
          currency={currency}
          fractionDigits={fractionDigits}
          locale={locale}
          className='text-sm/[1.5] text-inherit'
          originalPriceClassName='text-xs/[1.6] text-gray-500'
        />
      )}
    </dd>
  </div>
)

export const OrderDetailSummary: FC<OrderDetailSummaryProps> = ({
  order,
  locale,
  className,
}) => {
  const t = useTranslations('orderHistory')
  const headingId = useId()
  const discounts = summaryDiscounts(order)
  const discountFractionDigits = order.discountAmount?.fractionDigits
  const appliedCodes = (order.discountCodes ?? [])
    .filter(({ applied }) => applied)
    .map(({ code }) => code)
  const rowProps = { currency: order.currency, locale }
  const shippingReduced = discounts.shipping?.originalPrice !== undefined
  // Under the row the codes reduced: the item discount, else the order discount, else shipping
  const codesUnder =
    appliedCodes.length === 0
      ? undefined
      : discounts.items > 0
        ? 'items'
        : discounts.onTotal > 0
          ? 'onTotal'
          : shippingReduced
            ? 'shipping'
            : undefined
  const withCodes = (label: string, row: typeof codesUnder) => (
    <>
      {label}
      {codesUnder === row && (
        <span className='block text-xs wrap-anywhere'>
          {t('discountCodes', { codes: appliedCodes.join(', ') })}
        </span>
      )}
    </>
  )

  return (
    <section
      aria-labelledby={headingId}
      className={cn('border border-gray-100 p-4 md:p-8', className)}
    >
      <h3
        id={headingId}
        className='sr-only'
      >
        {t('orderSummary')}
      </h3>
      <dl className='space-y-2 text-gray-950'>
        <Row
          label={t('subtotal')}
          cents={order.subtotal.regularPriceInCents}
          fractionDigits={order.subtotal.fractionDigits}
          {...rowProps}
        />
        {discounts.shipping && (
          <Row
            label={withCodes(t('shippingCost'), 'shipping')}
            cents={discounts.shipping.price}
            originalCents={discounts.shipping.originalPrice}
            fractionDigits={
              (order.shippingInfo?.price ?? splitShippingPrice(order))
                ?.fractionDigits
            }
            {...rowProps}
          />
        )}
        {discounts.items > 0 && (
          <Row
            label={withCodes(t('discount'), 'items')}
            cents={-discounts.items}
            fractionDigits={discountFractionDigits}
            className='font-bold text-green-700'
            {...rowProps}
          />
        )}
        {discounts.onTotal > 0 && (
          <Row
            label={withCodes(t('orderDiscount'), 'onTotal')}
            cents={-discounts.onTotal}
            fractionDigits={discountFractionDigits}
            className='font-bold text-green-700'
            {...rowProps}
          />
        )}
        {order.tax && (
          <Row
            label={t('tax')}
            cents={order.tax.regularPriceInCents}
            fractionDigits={order.tax.fractionDigits}
            {...rowProps}
          />
        )}
      </dl>
      <div className='mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-gray-100 pt-4'>
        <span className='text-sm'>
          <span className='font-bold uppercase'>{t('total')}</span>{' '}
          <span className='text-xs text-gray-600'>({t('taxNote')})</span>
        </span>
        <FormattedPrice
          value={order.grandTotal.regularPriceInCents}
          currency={order.currency}
          fractionDigits={order.grandTotal.fractionDigits}
          locale={locale}
          className='text-base font-bold text-gray-950'
        />
      </div>
    </section>
  )
}
