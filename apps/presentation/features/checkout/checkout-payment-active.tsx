'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { ErrorDisplay } from '@/components/ui/error-display'
import { cn } from '@/lib/utils'
import { useCheckoutNavigation } from './components/checkout-steps-frame/use-checkout-navigation'
import { getNextStep } from './components/checkout-steps-frame/checkout-steps-config'
import { useCheckoutButtonLabel } from './components/checkout-steps-frame/use-checkout-button-label'
import { usePaymentMethods } from './hooks/use-payment-methods'
import { useSetPaymentMethod } from './hooks/use-set-payment-method'
import { usePaymentMethodSelection } from './hooks/use-payment-method-selection'
import { useCart } from '@/features/cart/cart-use-cart'
import type { PaymentMethodResponse } from '@core/contracts/cart/payment-method'
import { CheckoutBackLink } from './components/checkout-back-link'
import { PaymentMethodOptions } from './components/payment/payment-method-options'

// One empty list for every render: the selection hook compares lists by identity
const NO_METHODS: PaymentMethodResponse[] = []

export function PaymentActive() {
  const t = useTranslations('checkout.payment')
  const tCheckout = useTranslations('checkout')
  const locale = useLocale()
  const { handleNextStep } = useCheckoutNavigation('payment')
  const buttonLabel = useCheckoutButtonLabel('payment')
  const { cart } = useCart()
  const {
    data: paymentMethodsData,
    isLoading,
    error,
    isPlaceholderData,
  } = usePaymentMethods(cart)
  const { handleSetPaymentMethod, isPending } = useSetPaymentMethod()

  const paymentMethods = paymentMethodsData?.paymentMethods ?? NO_METHODS
  const chosen = cart?.paymentInfo

  const { selectedMethod, setSelectedMethod } = usePaymentMethodSelection({
    paymentMethods,
    cartPaymentMethodId: chosen?.method,
  })

  // The list on screen is this cart's, not the last one's kept while it is asked again
  const settled = !!paymentMethodsData && !isPlaceholderData
  // The billing country or total changed since the cart's method was chosen
  const withdrawn =
    settled &&
    !!chosen &&
    !paymentMethods.some(
      ({ id, provider }) => id === chosen.method && provider === chosen.provider
    )
  let notice: string | undefined
  if (settled && paymentMethods.length === 0) {
    notice = t('noMethodsAvailable')
  } else if (withdrawn) {
    notice = tCheckout('paymentMethodNotOffered')
  }

  // Set by the payment return; only this value counts, so a crafted link can show no other text
  const failure =
    useSearchParams().get('payment') === 'failed'
      ? tCheckout('paymentFailure')
      : undefined

  // A frame later, so the status regions are mounted and the step has taken focus before they are announced
  const [shown, setShown] = useState<{ failure?: string; notice?: string }>({})
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown({ failure, notice }))
    return () => cancelAnimationFrame(frame)
  }, [failure, notice])

  // aria-disabled, not disabled, so the pressed button keeps keyboard focus
  const refused = !selectedMethod || isPending || isPlaceholderData

  const handleContinue = async () => {
    if (refused) {
      return
    }
    const selectedPaymentMethod = paymentMethods.find(
      (method) => method.id === selectedMethod
    )
    if (!selectedPaymentMethod) {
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
    // Back on this step, the message would be about the wrong payment
    window.history.replaceState(null, '', window.location.pathname)
    handleNextStep()
  }

  const handlePaymentMethodChange = (value: string) => {
    setSelectedMethod(value)
  }

  return (
    <>
      <p
        role='status'
        className='text-gray-600'
      >
        {shown.failure}
      </p>
      {shown.failure && (
        <div className='mt-4 mb-6'>
          <CheckoutBackLink label={tCheckout('backToCart')} />
        </div>
      )}
      {isLoading && <LoadingSpinner className='size-6' />}
      {/* Both mounted while the methods load, so the message that replaces the spinner is announced */}
      <ErrorDisplay>
        {error && !paymentMethodsData && t('loadError')}
      </ErrorDisplay>
      <p
        role='status'
        className={cn(
          'text-gray-600',
          shown.notice && paymentMethods.length > 0 && 'mb-6'
        )}
      >
        {shown.notice}
      </p>
      {paymentMethods.length > 0 && (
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
                aria-disabled={refused}
                className='w-full'
              >
                {buttonLabel}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  )
}
