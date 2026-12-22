'use client'

import { useCart } from '@/features/cart/cart-use-cart'
import { useLocale, useTranslations } from 'next-intl'
import { usePaymentMethods } from '../../hooks/use-payment-methods'

export function PaymentPreview() {
  const locale = useLocale()
  const t = useTranslations('checkout.payment')
  const { cart } = useCart()
  const { data: paymentMethodsData } = usePaymentMethods(cart)

  const paymentMethodId = cart?.paymentInfo?.method
  const provider = cart?.paymentInfo?.provider
  const paymentMethods = paymentMethodsData?.paymentMethods || []

  const selectedMethod = paymentMethodId
    ? paymentMethods.find((m) => m.id === paymentMethodId)
    : undefined

  // The name the cart holds when the method is not offered for it any more (payment start then sends the shopper back)
  const description =
    selectedMethod?.localizedDescription?.[locale] ||
    selectedMethod?.name ||
    cart?.paymentInfo?.name

  return (
    <>
      {paymentMethodId && description && (
        <div className='space-y-1 text-sm text-gray-700'>
          <div>{description}</div>
          {/* No lighter grey: the preview card's 75% opacity takes gray-600 below 4.5:1 */}
          {provider && <div>{t('via', { interface: provider })}</div>}
        </div>
      )}
    </>
  )
}
