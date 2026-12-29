'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldError } from '@/components/ui/field'
import { useCart } from '@/features/cart/cart-use-cart'
import { useInitiatePayment } from './hooks/use-initiate-payment'
import { addToast } from '@/components/ui/toast'

export function ReviewActive() {
  const t = useTranslations('checkout.steps.review')
  const { cart } = useCart()
  const { handleInitiatePayment, isPending } = useInitiatePayment()
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [hasError, setHasError] = useState(false)

  const handlePlaceOrder = async () => {
    if (isPending) {
      return
    }
    if (!termsAccepted) {
      setHasError(true)
      return
    }

    if (!cart?.id) {
      addToast({
        type: 'error',
        children: t('noCartError', {
          default: 'No cart found. Please try again.',
        }),
      })
      return
    }

    setHasError(false)

    const result = await handleInitiatePayment()
    if (result?.paymentLink) {
      window.location.href = result.paymentLink
    }
  }

  const handleTermsChange = (checked: boolean) => {
    setTermsAccepted(checked === true)
    if (checked && hasError) {
      setHasError(false)
    }
  }

  return (
    <div className='flex flex-col gap-6'>
      <Field data-invalid={hasError}>
        <label className='flex cursor-pointer items-start gap-3'>
          <Checkbox
            id='accept-terms'
            aria-labelledby='accept-terms-label'
            checked={termsAccepted}
            onCheckedChange={handleTermsChange}
            invalid={hasError}
            className='mt-0.5 shrink-0'
          />
          <span
            id='accept-terms-label'
            className='flex-1 text-sm/[1.6] text-gray-700'
          >
            {t('acceptTerms')}
          </span>
        </label>
        <FieldError
          error={
            hasError
              ? { message: 'checkout.steps.review.termsRequired' }
              : undefined
          }
          variant='checkbox'
        />
      </Field>
      <div className='mt-6 flex justify-end'>
        <Button
          variant='primary'
          scheme='red'
          onClick={handlePlaceOrder}
          className='w-full'
          // aria-disabled, not disabled, so the pressed button keeps keyboard focus
          aria-disabled={isPending}
          aria-busy={isPending}
        >
          {isPending
            ? t('processing', { default: 'Processing...' })
            : t('buyNow')}
        </Button>
      </div>
    </div>
  )
}
