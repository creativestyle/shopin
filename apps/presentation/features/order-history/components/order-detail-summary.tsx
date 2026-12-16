import { type FC } from 'react'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import { FormattedPrice } from '@/components/ui/price/formatted-price'
import { DecoratedPrice } from '@/components/ui/price/decorated-price'
import { summaryDiscounts } from '@/features/cart/cart-summary-discounts'

interface OrderDetailSummaryProps {
  order: OrderResponse
  locale: string
}

export const OrderDetailSummary: FC<OrderDetailSummaryProps> = ({
  order,
  locale,
}) => {
  const t = useTranslations('orderHistory')
  const discounts = summaryDiscounts(order)
  const discountFractionDigits = order.discountAmount?.fractionDigits
  const appliedCodes = (order.discountCodes ?? [])
    .filter(({ applied }) => applied)
    .map(({ code }) => code)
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
      {discounts.items > 0 && (
        <div className='flex justify-between gap-4 text-sm'>
          <span>{t('discount')}</span>
          <FormattedPrice
            value={-discounts.items}
            currency={order.currency}
            fractionDigits={discountFractionDigits}
            locale={locale}
            className='shrink-0'
          />
        </div>
      )}
      {order.shippingInfo && discounts.shipping && (
        <div className='flex justify-between gap-4 text-sm'>
          <span className='min-w-0 break-words'>
            {t('shippingWithMethod', {
              method: order.shippingInfo.shippingMethodName,
            })}
          </span>
          {discounts.shipping.originalPrice === undefined ? (
            <FormattedPrice
              value={discounts.shipping.price}
              currency={order.currency}
              fractionDigits={order.shippingInfo.price.fractionDigits}
              locale={locale}
              className='shrink-0'
            />
          ) : (
            <DecoratedPrice
              price={discounts.shipping.price}
              originalPrice={discounts.shipping.originalPrice}
              currency={order.currency}
              fractionDigits={order.shippingInfo.price.fractionDigits}
              locale={locale}
              wrapperClassName='shrink-0'
              className='text-sm/[1.5]'
              originalPriceClassName='text-xs/[1.6] text-gray-500'
            />
          )}
        </div>
      )}
      {/* After shipping: it comes off items and shipping together */}
      {discounts.onTotal > 0 && (
        <div className='flex justify-between gap-4 text-sm'>
          <span>{t('orderDiscount')}</span>
          <FormattedPrice
            value={-discounts.onTotal}
            currency={order.currency}
            fractionDigits={discountFractionDigits}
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
      {/* After the total, apart from the rows: amounts can include automatic promotions */}
      {appliedCodes.length > 0 && (
        <p className='text-xs wrap-anywhere text-gray-500'>
          {t('discountCodes', { codes: appliedCodes.join(', ') })}
        </p>
      )}
    </div>
  )
}
