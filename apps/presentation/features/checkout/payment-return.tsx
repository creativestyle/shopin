'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import type { OrderRefusal } from '@core/contracts/cart/payment-method'
import { useRouter } from '@/lib/navigation'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { SITE_NAME } from '@/features/seo/site-metadata'
import { useCart } from '@/features/cart/cart-use-cart'
import { lineItemLabel } from '@/lib/line-item-attributes'
import { CheckoutBackLink } from './components/checkout-back-link'
import { useCheckoutService } from './hooks/use-checkout-service'
import {
  generateToken,
  getStoredToken,
  saveToken,
} from './hooks/use-order-token'

/**
 * Asks without a single answer until the shopper reads that the payment is unconfirmed: about 30 s of waits, plus the
 * time each ask takes to fail.
 */
export const UNANSWERED_ASKS = 8

/** The wait after the `asked`-th ask while pending or without an answer: from 2 s, a quarter longer each time, to 60 s. */
export const askAgainMs = (asked: number) =>
  Math.min(2000 * 1.25 ** (asked - 1), 60_000)

type Shown = 'processing' | 'pending' | 'unconfirmed' | 'unordered'

const SHOWN_KEY = {
  processing: 'processingOrder',
  pending: 'paymentPending',
  unconfirmed: 'paymentUnconfirmed',
  unordered: 'paymentUnordered',
} as const

/**
 * Why the paid cart was not ordered, if known, and the way back to the cart unless it was ordered already.
 * Busy until the cart that names the short lines is read, or can't be.
 */
function RefusedOrder({
  refusal,
  setBusy,
}: {
  refusal?: OrderRefusal
  setBusy: (busy: boolean) => void
}) {
  const t = useTranslations('checkout')
  const locale = useLocale()
  const { cart, isLoading, isFetchedAfterMount } = useCart()

  // The first read only: a failed one, tried again later, must not hide the message
  const reading =
    refusal?.reason === 'outOfStock' && isLoading && !isFetchedAfterMount
  // Layout effect: the refund message and the reason reach the screen as one change
  useLayoutEffect(() => setBusy(reading), [reading, setBusy])
  if (reading) {
    return null
  }

  let reason: string | undefined
  if (refusal?.reason !== 'outOfStock') {
    reason = refusal && t(`orderRefused.${refusal.reason}`)
  } else {
    const short = refusal.details.lines.map(({ lineItemId }) => lineItemId)
    const names = new Set(
      cart?.lineItems.filter(({ id }) => short.includes(id)).map(lineItemLabel)
    )
    reason =
      names.size > 0
        ? t('quantityAboveStock', {
            items: new Intl.ListFormat(locale).format(names),
          })
        : t('quantityAboveStockUnnamed')
  }

  return (
    <>
      {reason && <p className='text-sm text-gray-600'>{reason}</p>}
      {refusal?.reason !== 'alreadyOrdered' && (
        <CheckoutBackLink label={t('backToCart')} />
      )}
    </>
  )
}

/**
 * The shopper back from the payment provider: the BFF asks the payment integration. Paid opens the order's
 * confirmation; pending says so and asks again, for as long as the page is open and visible; so does no answer, which
 * after a while says the payment is unconfirmed; a payment this browser did not start for its cart says that at once
 * and asks no more; paid but not ordered says it is refunded, why, and leads back to the cart to order again; failed
 * or cancelled goes back to the payment step with a message.
 */
export function PaymentReturn() {
  const t = useTranslations('checkout')
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const { checkoutService } = useCheckoutService()
  const [shown, setShown] = useState<Shown>('processing')
  const [refusal, setRefusal] = useState<OrderRefusal>()
  /** A `returnPayment` call is in flight (it starts on mount), or a refused order's cart is being read. */
  const [busy, setBusy] = useState(true)
  const query = searchParams.toString()

  const ask = useEffectEvent(async (stopped: () => boolean) => {
    const { paymentId, ...params } = Object.fromEntries(
      new URLSearchParams(query)
    )
    setBusy(true)
    const result = await checkoutService
      .returnPayment({ paymentId, params })
      .catch(() => null)
    if (stopped()) {
      return 'done'
    }
    setBusy(result?.status === 'unordered')
    if (result?.status === 'paid' && result.orderId) {
      queryClient.removeQueries({ queryKey: cartKeys.all })
      const token = getStoredToken(result.orderId)?.token ?? generateToken()
      saveToken(result.orderId, token)
      router.replace(
        `/checkout/complete?${new URLSearchParams({ orderId: result.orderId, token })}`
      )
      return 'done'
    }
    if (result?.status === 'unordered') {
      setRefusal(result.refusal)
      setShown('unordered')
      // The page's own title says the payment is being processed
      document.title = `${t('paymentUnordered')} | ${SITE_NAME}`
      return 'done'
    }
    if (result?.status === 'failed') {
      addToast({ type: 'error', children: t('paymentFailure') })
      router.replace('/checkout/payment')
      return 'done'
    }
    if (result?.status === 'unknown') {
      setShown('unconfirmed')
      return 'done'
    }
    if (result) {
      setShown('pending')
    }
    return 'again'
  })

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    // The next ask while one is due, none while one is in flight: the timer and the tab never start two
    let next: (() => void) | undefined
    const run = async (asked: number) => {
      clearTimeout(timer)
      next = undefined
      if ((await ask(() => stopped)) === 'done') {
        return
      }
      if (asked === UNANSWERED_ASKS) {
        setShown((now) => (now === 'processing' ? 'unconfirmed' : now))
      }
      next = () => void run(asked + 1)
      timer = setTimeout(askIfVisible, askAgainMs(asked))
    }
    // A hidden tab does not ask; shown again, it asks at once
    const askIfVisible = () => {
      if (!document.hidden) {
        next?.()
      }
    }
    void run(1)
    document.addEventListener('visibilitychange', askIfVisible)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', askIfVisible)
    }
  }, [query])

  // The refund message waits for its reason: a screen reader hears both, once
  const message = shown === 'unordered' && busy ? 'processing' : shown

  return (
    <div
      role='status'
      aria-busy={busy}
      className='flex flex-col items-center gap-4 text-center'
    >
      {message === 'processing' && <LoadingSpinner className='size-8' />}
      <p className='text-sm text-gray-600'>{t(SHOWN_KEY[message])}</p>
      {shown === 'unordered' && (
        <RefusedOrder
          refusal={refusal}
          setBusy={setBusy}
        />
      )}
    </div>
  )
}
