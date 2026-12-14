'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ErrorDisplay } from '@/components/ui/error-display'
import { CheckoutBackLink } from './components/checkout-back-link'

interface CheckoutErrorProps {
  retry: () => void
}

/** Checkout's error boundary content; never shows the error's message. */
export function CheckoutError({ retry }: CheckoutErrorProps) {
  const t = useTranslations('checkout')

  return (
    <div className='flex min-h-[50vh] flex-col items-center justify-center gap-6 px-4'>
      <h1 className='text-2xl font-bold text-gray-900'>{t('title')}</h1>
      <ErrorDisplay centered>{t('loadError')}</ErrorDisplay>
      <Button onClick={retry}>{t('retry')}</Button>
      <CheckoutBackLink label={t('backToCart')} />
    </div>
  )
}
