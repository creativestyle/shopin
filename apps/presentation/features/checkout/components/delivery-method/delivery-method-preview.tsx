'use client'

import { useTranslations } from 'next-intl'
import { useCart } from '@/features/cart/cart-use-cart'
import { useShippingMethods } from '../../hooks/use-shipping-methods'
import { summaryDiscounts } from '@/features/cart/cart-summary-discounts'
import { DeliveryMethodLabel } from './delivery-method-label'

export function DeliveryMethodPreview() {
  const { cart } = useCart()
  const t = useTranslations('shippingSplit')

  const shippingInfo = cart?.shippingInfo
  const hasShippingInfo =
    shippingInfo?.shippingMethodName && shippingInfo?.shippingMethodId

  const { data: shippingMethodsData } = useShippingMethods(!!hasShippingInfo)
  const selectedMethod = shippingMethodsData?.shippingMethods.find(
    (method) => method.id === shippingInfo?.shippingMethodId
  )
  // The price to pay after a shipping discount, as in the summary
  const shipping = cart ? summaryDiscounts(cart).shipping : undefined

  if (cart?.shippingSplit?.length) {
    return (
      <ul className='space-y-1 text-sm text-gray-700'>
        {cart.shippingSplit.map(({ key, shippingInfo: info }, index) => (
          <li key={key}>
            {t('heading', { number: index + 1 })}:{' '}
            {info?.shippingMethodName ?? '–'}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <>
      {hasShippingInfo && shippingInfo && shipping && (
        <DeliveryMethodLabel
          name={
            selectedMethod?.description ||
            selectedMethod?.name ||
            shippingInfo.shippingMethodName
          }
          deliveryTime={selectedMethod?.deliveryTime}
          priceInCents={shipping.price}
          originalPriceInCents={shipping.originalPrice}
          currency={shippingInfo.price.currency || cart.currency}
          fractionDigits={shippingInfo.price.fractionDigits}
          freeAboveInCents={selectedMethod?.freeAbove?.regularPriceInCents}
          freeAboveCurrency={
            selectedMethod?.freeAbove?.currency || cart.currency
          }
          freeAboveFractionDigits={selectedMethod?.freeAbove?.fractionDigits}
          variant='preview'
        />
      )}
    </>
  )
}
