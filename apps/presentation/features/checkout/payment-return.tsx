'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import type { OrderRefusal } from '@core/contracts/cart/payment-method'
import { useRouter } from '@/lib/navigation'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { useCart } from '@/features/cart/cart-use-cart'
import { lineItemLabel } from '@/lib/line-item-attributes'
import { CheckoutBackLink } from './components/checkout-back-link'
import { useCheckoutService } from './hooks/use-checkout-service'
import {
  generateToken,
  getStoredToken,
  saveToken,
} from './hooks/use-order-token'

/** While pending (or the BFF unreachable), it is asked again this often, this many times (the provider's confirmation creates the order). */
export const PENDING_POLL_MS = 2000
export const PENDING_POLL_ATTEMPTS = 15

type Shown = 'processing' | 'pending' | 'unconfirmed' | 'unordered'

const SHOWN_KEY = {
  pending: 'paymentPending',
  unconfirmed: 'paymentUnconfirmed',
  unordered: 'paymentUnordered',
} as const

/** Why the paid cart was not ordered, if known, and the way back to the cart unless it was ordered already. */
function RefusedOrder({ refusal }: { refusal?: OrderRefusal }) {
  const t = useTranslations('checkout')
  const locale = useLocale()
  const { cart, isLoading } = useCart()

  let reason: string | undefined
  if (refusal?.reason !== 'outOfStock') {
    reason = refusal && t(`orderRefused.${refusal.reason}`)
  } else if (!isLoading) {
    // Only once the cart is read, so a screen reader hears the line once, with the names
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
 * confirmation; pending (or no answer) says so and asks again, then says it is unconfirmed; paid but not ordered
 * says it is refunded, why, and leads back to the cart to order again; failed or cancelled goes back to the payment
 * step with a message.
 */
export function PaymentReturn() {
  const t = useTranslations('checkout')
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const { checkoutService } = useCheckoutService()
  const [shown, setShown] = useState<Shown>('processing')
  const [refusal, setRefusal] = useState<OrderRefusal>()
  /** A `returnPayment` call is in flight; it starts on mount. */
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
    setBusy(false)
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
      return 'done'
    }
    if (result?.status === 'failed') {
      addToast({ type: 'error', children: t('paymentFailure') })
      router.replace('/checkout/payment')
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
    const run = async (attempt: number) => {
      const next = await ask(() => stopped)
      if (next === 'done') {
        return
      }
      if (attempt < PENDING_POLL_ATTEMPTS) {
        timer = setTimeout(() => run(attempt + 1), PENDING_POLL_MS)
      } else {
        setShown('unconfirmed')
      }
    }
    void run(1)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [query])

  return (
    <div
      role='status'
      aria-busy={busy}
      className='flex flex-col items-center gap-4 text-center'
    >
      {shown === 'processing' && <LoadingSpinner className='size-8' />}
      <p className='text-sm text-gray-600'>
        {shown === 'processing' ? t('processingOrder') : t(SHOWN_KEY[shown])}
      </p>
      {shown === 'unordered' && <RefusedOrder refusal={refusal} />}
    </div>
  )
}
