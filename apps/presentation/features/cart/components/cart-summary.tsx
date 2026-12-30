'use client'

import type { CartResponse } from '@core/contracts/cart/cart'
import type { OrderResponse } from '@core/contracts/order/order'
import { splitShippingPrice } from '@core/contracts/cart/shipping-split'
import { PromoCodeSection } from './promo-code-section'
import { PriceRow } from './price-row'
import { CartTotalDisplay } from './cart-total-display'
import { Divider } from '@/components/ui/divider'
import { FormattedPrice } from '@/components/ui/price/formatted-price'
import { useTranslations, useLocale } from 'next-intl'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { summaryDiscounts } from '../cart-summary-discounts'

interface CartSummaryProps {
  cart: CartResponse | OrderResponse
  variant?: 'default' | 'modal' | 'checkout'
  className?: string
  actions?: ReactNode
  showPromoCode?: boolean
}

export function CartSummary({
  cart,
  variant = 'default',
  className,
  actions,
  showPromoCode = true,
}: CartSummaryProps) {
  const locale = useLocale()
  const t = useTranslations('cart')
  const shippingPrice = cart.shippingSplit?.length
    ? splitShippingPrice(cart)
    : cart.shippingInfo?.price
  const discounts = summaryDiscounts(cart)
  const discountFractionDigits = cart.discountAmount?.fractionDigits ?? 2
  // The discounts behind a row, by name; one without a name is only in the row's amount
  const discountNames = (
    target: 'items' | 'shipping' | 'total',
    row: string
  ) => {
    const named = cart.discounts?.filter((d) => d.target === target && d.name)
    return named?.length ? (
      // Safari drops the list semantics of an unstyled list
      <ul
        role='list'
        aria-label={row}
        className='w-full pl-4 text-sm/[1.6] text-gray-600'
      >
        {named.map(({ id, name, amount }) => (
          <li
            key={id}
            className='flex justify-between gap-4'
          >
            <span className='min-w-0 wrap-anywhere'>{name}</span>
            <FormattedPrice
              value={-amount.regularPriceInCents}
              currency={amount.currency}
              fractionDigits={amount.fractionDigits}
              locale={locale}
              className='shrink-0 text-inherit'
            />
          </li>
        ))}
      </ul>
    ) : null
  }

  const content = (
    <>
      {showPromoCode && (
        <>
          <PromoCodeSection
            label={t('summary.promoCode')}
            appliedCodes={cart.discountCodes}
            cart={cart}
          />
          <Divider />
        </>
      )}
      <div
        aria-live='polite'
        aria-atomic='true'
        className='flex w-full flex-col gap-4'
      >
        <div className='flex w-full flex-col items-start gap-2'>
          <PriceRow
            label={t('summary.subtotal')}
            value={cart.subtotal.regularPriceInCents}
            currency={cart.subtotal.currency ?? cart.currency}
            fractionDigits={cart.subtotal.fractionDigits ?? 2}
            locale={locale}
          />
          {discounts.items > 0 && (
            <PriceRow
              label={t('summary.discount')}
              value={-discounts.items}
              currency={cart.currency}
              fractionDigits={discountFractionDigits}
              locale={locale}
            />
          )}
          {discountNames('items', t('summary.discount'))}
          <PriceRow
            label={t('summary.shipping')}
            value={discounts.shipping?.price}
            originalValue={discounts.shipping?.originalPrice}
            currency={shippingPrice?.currency ?? cart.currency}
            fractionDigits={shippingPrice?.fractionDigits ?? 2}
            locale={locale}
            placeholder={t('summary.shippingAtCheckout')}
          />
          {discountNames('shipping', t('summary.shipping'))}
          {/* After shipping: it comes off items and shipping together */}
          {discounts.onTotal > 0 && (
            <PriceRow
              label={t('summary.orderDiscount')}
              value={-discounts.onTotal}
              currency={cart.currency}
              fractionDigits={discountFractionDigits}
              locale={locale}
            />
          )}
          {discountNames('total', t('summary.orderDiscount'))}
          {cart.tax && (
            <PriceRow
              label={t('summary.includedTax')}
              value={cart.tax.regularPriceInCents}
              currency={cart.tax.currency ?? cart.currency}
              fractionDigits={cart.tax.fractionDigits ?? 2}
              locale={locale}
            />
          )}
        </div>
        <Divider />
        <CartTotalDisplay
          total={cart.grandTotal.regularPriceInCents}
          currency={cart.grandTotal.currency ?? cart.currency}
          fractionDigits={cart.grandTotal.fractionDigits ?? 2}
        />
      </div>
      {actions && (
        <>
          <Divider />
          {actions}
        </>
      )}
    </>
  )

  if (variant === 'modal') {
    return (
      <div
        className={cn(
          'flex w-full shrink-0 flex-col items-start gap-4 px-8 pt-4 pb-8',
          className
        )}
      >
        {content}
      </div>
    )
  }

  if (variant === 'checkout') {
    return (
      <div className={cn('flex w-full flex-col gap-4', className)}>
        {content}
      </div>
    )
  }

  return (
    <div
      className={cn(
        'w-full rounded-lg border border-gray-100 bg-white',
        className
      )}
    >
      <div className='flex flex-col gap-4 p-4 lg:p-8'>{content}</div>
    </div>
  )
}
