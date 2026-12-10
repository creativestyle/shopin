'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { HttpError } from '@/lib/error-utils'
import {
  useBffClientMutation,
  useMutationErrorHandler,
} from '@/lib/bff/utils/mutations'
import { useCheckoutService } from './use-checkout-service'
import { checkoutKeys } from '../checkout-keys'

/**
 * Starts payment for the shopper's cart; a cart the BFF can no longer take payment for (404, 409) is dropped from
 * every view. 423: an earlier payment of the cart may still pay.
 */
export function useInitiatePayment() {
  const { checkoutService } = useCheckoutService()
  const queryClient = useQueryClient()
  const handleError = useMutationErrorHandler()
  const t = useTranslations('checkout')

  const mutation = useBffClientMutation({
    mutationKey: checkoutKeys.mutations.initiatePayment(),
    errorMessage: null,
    mutationFn: async (): Promise<{ paymentLink: string }> => {
      return await checkoutService.initiatePayment()
    },
    onError: async (error) => {
      if (
        HttpError.hasStatusCode(error, 404) ||
        HttpError.isConflictError(error)
      ) {
        // Reset, not remove: every mounted cart view (the header's count too) asks the BFF again
        await queryClient.resetQueries({ queryKey: cartKeys.all })
        addToast({ type: 'info', children: t('orderAlreadyExists') })
        return
      }
      if (HttpError.hasStatusCode(error, 423)) {
        addToast({ type: 'info', children: t('paymentInProgress') })
        return
      }
      handleError(error, t('paymentInitiationError'))
    },
  })

  const handleInitiatePayment = async (): Promise<{
    paymentLink: string
  } | null> => {
    const result = await mutation.mutateAsync()
    return result.success ? result.data : null
  }

  return {
    handleInitiatePayment,
    isPending: mutation.isPending,
  }
}
