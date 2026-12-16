import { type FC, type ReactNode, useId } from 'react'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import { FormattedPrice } from '@/components/ui/price/formatted-price'
import { cn } from '@/lib/utils'

interface OrderDetailSummaryProps {
  order: OrderResponse
  locale: string
  className?: string
}

type Price = OrderResponse['subtotal']

const Row: FC<{
  label: ReactNode
  price: Price
  sign?: 1 | -1
  currency: string
  locale: string
  className?: string
}> = ({ label, price, sign = 1, currency, locale, className }) => (
  <div className={cn('flex justify-between gap-4 text-sm', className)}>
    <dt className='min-w-0 break-words'>{label}</dt>
    <dd className='shrink-0'>
      <FormattedPrice
        value={sign * price.regularPriceInCents}
        currency={currency}
        fractionDigits={price.fractionDigits}
        locale={locale}
        className='text-inherit'
      />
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
  const discount = order.discountAmount
  const appliedCodes = (order.discountCodes ?? [])
    .filter(({ applied }) => applied)
    .map(({ code }) => code)
  const rowProps = { currency: order.currency, locale }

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
          price={order.subtotal}
          {...rowProps}
        />
        {order.shippingInfo && (
          <Row
            label={t('shippingCost')}
            price={order.shippingInfo.price}
            {...rowProps}
          />
        )}
        {discount && discount.regularPriceInCents > 0 && (
          <Row
            // The amount can include automatic promotions, so the codes are listed apart from it
            label={
              <>
                {t('discount')}
                {appliedCodes.length > 0 && (
                  <span className='block text-xs wrap-anywhere'>
                    {t('discountCodes', { codes: appliedCodes.join(', ') })}
                  </span>
                )}
              </>
            }
            price={discount}
            sign={-1}
            className='font-bold text-green-700'
            {...rowProps}
          />
        )}
        {order.tax && (
          <Row
            label={t('tax')}
            price={order.tax}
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
