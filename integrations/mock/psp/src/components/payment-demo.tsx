'use client'

import { useState, useSyncExternalStore } from 'react'
import { useParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import type { PaymentPageProps } from '@core/contracts/cart/payment-method'

const subscribeNoop = () => () => {}

export function PaymentDemo({ onPayNow }: PaymentPageProps) {
  const params = useParams()
  const locale = useLocale()
  const paymentId = params?.paymentId as string
  const query = `paymentId=${encodeURIComponent(paymentId)}`
  const [isPaying, setIsPaying] = useState(false)
  // Pay Now stays disabled until hydration attaches its click handler
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  )

  const handlePayNow = async () => {
    setIsPaying(true)
    if (!(await onPayNow(paymentId))) {
      setIsPaying(false)
      return
    }
    // The success callback page creates the order
    window.location.href = `/${locale}/checkout/payment/success?${query}`
  }

  return (
    <div className='w-full max-w-md rounded-lg border border-gray-200 bg-white p-8 shadow-sm'>
      <div className='mb-6 text-center'>
        <h1 className='mb-2 text-2xl font-bold text-gray-950'>
          Demo Payment Provider
        </h1>
        <p className='text-sm text-gray-600'>
          This is a demo payment page. Choose an option to simulate payment.{' '}
          {paymentId}
        </p>
      </div>

      <div className='flex flex-col gap-4'>
        <button
          type='button'
          onClick={handlePayNow}
          disabled={!mounted || isPaying}
          className='inline-flex h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[40px] px-[30px] text-sm font-bold leading-tight text-white transition-all duration-200 bg-rose-700 hover:bg-rose-600 active:bg-rose-600 outline-none disabled:pointer-events-none disabled:cursor-default disabled:bg-gray-50 disabled:text-gray-300 w-full'
        >
          Pay Now
        </button>
        {/* The failure callback page shows the error */}
        <a
          href={`/${locale}/checkout/payment/failure?${query}`}
          aria-disabled={isPaying}
          className='inline-flex h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[40px] border-2 border-gray-950 bg-white px-[30px] text-sm font-bold leading-tight text-gray-950 transition-all duration-200 hover:bg-gray-50 active:bg-gray-50 outline-none aria-disabled:pointer-events-none aria-disabled:cursor-default aria-disabled:border-gray-300 aria-disabled:bg-transparent aria-disabled:text-gray-300 w-full'
        >
          Simulate Failed Payment
        </a>
      </div>
    </div>
  )
}
