'use client'

import { useCart } from '@/features/cart/cart-use-cart'
import { useShippingMethods } from '../../hooks/use-shipping-methods'
import { DeliveryMethodLabel } from './delivery-method-label'

export function DeliveryMethodPreview() {
  const { cart } = useCart()

  const shippingInfo = cart?.shippingInfo
  const hasShippingInfo =
    shippingInfo?.shippingMethodName && shippingInfo?.shippingMethodId

  const { data: shippingMethodsData } = useShippingMethods(!!hasShippingInfo)
  const selectedMethod = shippingMethodsData?.shippingMethods.find(
    (method) => method.id === shippingInfo?.shippingMethodId
  )

  return (
    <>
      {hasShippingInfo && shippingInfo && (
        <DeliveryMethodLabel
          name={
            selectedMethod?.description ||
            selectedMethod?.name ||
            shippingInfo.shippingMethodName
          }
          deliveryTime={selectedMethod?.deliveryTime}
          priceInCents={shippingInfo.price.regularPriceInCents}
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
