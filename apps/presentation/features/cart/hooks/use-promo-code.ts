'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useCartService } from './use-cart-service'
import { useBffClientMutation } from '@/lib/bff/utils/mutations'
import { cartKeys } from '../cart-keys'
import { PromoCodeError } from '../promo-code-error'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { SignedOutError } from '@/lib/bff/utils/signed-out'
import type { CartResponse } from '@core/contracts/cart/cart'

type PromoCodeFeedback =
  // cart: the cached cart the message describes; a later cart makes it stale
  | { type: 'success'; message: string; cart?: CartResponse }
  | { type: 'error'; message: string }
  | null

export function usePromoCode() {
  const { cartService } = useCartService()
  const queryClient = useQueryClient()
  const t = useTranslations('cart.promoCode')
  const [feedback, setFeedback] = useState<PromoCodeFeedback>(null)

  const updateCart = async (data: CartResponse) => {
    await queryClient.cancelQueries({ queryKey: cartKeys.all, exact: true })
    queryClient.setQueryData(cartKeys.all, data)
    // The cached object, the one useCart hands out
    return queryClient.getQueryData<CartResponse>(cartKeys.all) ?? data
  }

  // errorMessage: null — the message is shown inline and announced, not in a toast.
  const applyMutation = useBffClientMutation({
    mutationKey: cartKeys.mutations.applyDiscountCode(),
    errorMessage: null,
    mutationFn: async (request: { code: string }) => {
      return await cartService.applyDiscountCode(request)
    },
    onSuccess: async (data) => {
      const cart = await updateCart(data)
      setFeedback({ type: 'success', message: t('success'), cart })
    },
    onError: (error: unknown) => {
      // the signed-out notice tells it, never as an error
      if (error instanceof SignedOutError) {
        return
      }
      if (error instanceof RateLimitError) {
        setFeedback({ type: 'error', message: t('errors.tooManyRequests') })
        return
      }
      const reason = error instanceof PromoCodeError ? error.reason : null
      setFeedback({
        type: 'error',
        message: reason ? t(`errors.${reason}`) : t('errors.generic'),
      })
    },
  })

  const removeMutation = useBffClientMutation({
    mutationKey: cartKeys.mutations.removeDiscountCode(),
    errorMessage: null,
    mutationFn: async (request: { discountCodeId: string }) => {
      return await cartService.removeDiscountCode(request)
    },
    onSuccess: async (data) => {
      const cart = await updateCart(data)
      setFeedback({ type: 'success', message: t('removed'), cart })
    },
    onError: (error: unknown) => {
      if (error instanceof SignedOutError) {
        return
      }
      setFeedback({ type: 'error', message: t('errors.generic') })
    },
  })

  return {
    applyCode: applyMutation.mutateAsync,
    removeCode: removeMutation.mutateAsync,
    isApplying: applyMutation.isPending,
    isRemoving: removeMutation.isPending,
    feedback,
    clearFeedback: () => setFeedback(null),
  }
}
