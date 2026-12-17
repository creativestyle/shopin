import { type FC } from 'react'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import { splitShippingPrice } from '@core/contracts/cart/shipping-split'
import { FormattedPrice } from '@/components/ui/price/formatted-price'

interface OrderDetailSummaryProps {
  order: OrderResponse
  locale: string
}

export const OrderDetailSummary: FC<OrderDetailSummaryProps> = ({
  order,
  locale,
}) => {
  const t = useTranslations('orderHistory')
  const discount = order.discountAmount
  const appliedCodes = (order.discountCodes ?? [])
    .filter(({ applied }) => applied)
    .map(({ code }) => code)
  // An order shipped to several addresses: every address's method once
  const splitShipping = order.shippingSplit?.length
    ? splitShippingPrice(order)
    : undefined

  return (
    <div className='space-y-2 border-t border-gray-200 pt-4'>
      <div className='flex justify-between text-sm'>
        <span>{t('subtotal')}</span>
        <FormattedPrice
          value={order.subtotal.regularPriceInCents}
          currency={order.currency}
          fractionDigits={order.subtotal.fractionDigits}
          locale={locale}
        />
      </div>
      {discount && discount.regularPriceInCents > 0 && (
        <div className='text-sm'>
          <div className='flex justify-between gap-4'>
            <span>{t('discount')}</span>
            <FormattedPrice
              value={-discount.regularPriceInCents}
              currency={order.currency}
              fractionDigits={discount.fractionDigits}
              locale={locale}
              className='shrink-0'
            />
          </div>
          {/* The amount can include automatic promotions, so the codes are listed apart from it */}
          {appliedCodes.length > 0 && (
            <p className='text-xs wrap-anywhere text-gray-500'>
              {t('discountCodes', { codes: appliedCodes.join(', ') })}
            </p>
          )}
        </div>
      )}
      {splitShipping && (
        <div className='flex justify-between gap-4 text-sm'>
          <span>{t('shipping')}</span>
          <FormattedPrice
            value={splitShipping.regularPriceInCents}
            currency={order.currency}
            fractionDigits={splitShipping.fractionDigits}
            locale={locale}
            className='shrink-0'
          />
        </div>
      )}
      {order.shippingInfo && (
        <div className='flex justify-between gap-4 text-sm'>
          <span className='min-w-0 break-words'>
            {t('shippingWithMethod', {
              method: order.shippingInfo.shippingMethodName,
            })}
          </span>
          <FormattedPrice
            value={order.shippingInfo.price.regularPriceInCents}
            currency={order.currency}
            fractionDigits={order.shippingInfo.price.fractionDigits}
            locale={locale}
            className='shrink-0'
          />
        </div>
      )}
      {order.tax && (
        <div className='flex justify-between text-sm'>
          <span>{t('tax')}</span>
          <FormattedPrice
            value={order.tax.regularPriceInCents}
            currency={order.currency}
            fractionDigits={order.tax.fractionDigits}
            locale={locale}
          />
        </div>
      )}
      <div className='flex justify-between border-t border-gray-200 pt-2 font-semibold'>
        <span>{t('total')}</span>
        <FormattedPrice
          value={order.grandTotal.regularPriceInCents}
          currency={order.currency}
          fractionDigits={order.grandTotal.fractionDigits}
          locale={locale}
          className='font-semibold text-inherit'
        />
      </div>
    </div>
  )
}
