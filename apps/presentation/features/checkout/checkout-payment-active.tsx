'use client'

import { useTranslations, useLocale } from 'next-intl'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { ErrorDisplay } from '@/components/ui/error-display'
import { useCheckoutNavigation } from './components/checkout-steps-frame/use-checkout-navigation'
import { getNextStep } from './components/checkout-steps-frame/checkout-steps-config'
import { useCheckoutButtonLabel } from './components/checkout-steps-frame/use-checkout-button-label'
import { usePaymentMethods } from './hooks/use-payment-methods'
import { useSetPaymentMethod } from './hooks/use-set-payment-method'
import { usePaymentMethodSelection } from './hooks/use-payment-method-selection'
import { useCart } from '@/features/cart/cart-use-cart'
import { PaymentMethodOptions } from './components/payment/payment-method-options'

export function PaymentActive() {
  const t = useTranslations('checkout.payment')
  const locale = useLocale()
  const { handleNextStep } = useCheckoutNavigation('payment')
  const buttonLabel = useCheckoutButtonLabel('payment')
  const { cart } = useCart()
  const { data: paymentMethodsData, isLoading, error } = usePaymentMethods(cart)
  const { handleSetPaymentMethod, isPending } = useSetPaymentMethod()

  const paymentMethods = paymentMethodsData?.paymentMethods || []

  const cartPaymentMethodId = cart?.paymentInfo?.method

  const { selectedMethod, setSelectedMethod } = usePaymentMethodSelection({
    paymentMethods,
    cartPaymentMethodId,
  })

  const handleContinue = async () => {
    if (selectedMethod) {
      const selectedPaymentMethod = paymentMethods.find(
        (method) => method.id === selectedMethod
      )

      if (!selectedPaymentMethod?.provider) {
        return
      }

      const localizedName =
        selectedPaymentMethod.localizedDescription?.[locale] ||
        selectedPaymentMethod.name

      const updatedCart = await handleSetPaymentMethod({
        paymentMethodId: selectedPaymentMethod.id,
        provider: selectedPaymentMethod.provider,
        paymentMethodName: localizedName,
        localizedDescription: selectedPaymentMethod.localizedDescription,
      })
      if (!updatedCart) {
        return
      }
      handleNextStep()
    }
  }

  const handlePaymentMethodChange = (value: string) => {
    setSelectedMethod(value)
  }

  if (isLoading) {
    return <LoadingSpinner className='size-6' />
  }

  if (error && !paymentMethodsData) {
    return <ErrorDisplay>{t('loadError')}</ErrorDisplay>
  }

  if (paymentMethods.length === 0) {
    return <div className='text-gray-600'>{t('noMethodsAvailable')}</div>
  }

  return (
    <>
      <PaymentMethodOptions
        paymentMethods={paymentMethods}
        selectedMethod={selectedMethod}
        onValueChange={handlePaymentMethodChange}
      />
      {getNextStep('payment') !== null && (
        <div className='mt-6 flex justify-end'>
          <Button
            variant='primary'
            scheme='red'
            onClick={handleContinue}
            disabled={!selectedMethod || isPending}
            className='w-full'
          >
            {buttonLabel}
          </Button>
        </div>
      )}
    </>
  )
}
