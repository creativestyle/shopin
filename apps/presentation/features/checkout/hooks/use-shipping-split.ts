'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import type {
  CartResponse,
  SetShippingSplitRequest,
  SetSplitShippingMethodRequest,
} from '@core/contracts/cart/cart'
import { cartKeys } from '@/features/cart/cart-keys'
import {
  useBffClientMutation,
  useMutationErrorHandler,
} from '@/lib/bff/utils/mutations'
import { addToast } from '@/components/ui/toast'
import { useCheckoutService } from './use-checkout-service'
import { checkoutKeys, shippingMethodsKeys } from '../checkout-keys'
import { ShippingSplitRefusal } from '../shipping-split-error'

/** The cart to several addresses, each address's delivery method, and back to one address. */
export function useShippingSplit() {
  const { checkoutService } = useCheckoutService()
  const queryClient = useQueryClient()
  const handleError = useMutationErrorHandler()
  const t = useTranslations('checkout')

  const onSuccess = (cart: CartResponse) => {
    queryClient.setQueryData(cartKeys.all, cart)
  }

  const setSplit = useBffClientMutation({
    mutationKey: checkoutKeys.mutations.setShippingSplit(),
    errorMessage: null,
    mutationFn: (request: SetShippingSplitRequest) =>
      checkoutService.setShippingSplit(request),
    onSuccess: (cart) => {
      onSuccess(cart)
      // The methods depend on the addresses
      void queryClient.invalidateQueries({ queryKey: shippingMethodsKeys.all })
    },
    onError: async (error) => {
      if (error instanceof ShippingSplitRefusal) {
        const message = {
          overAssigned: 'overAssignedReason',
          noShippingMethod: 'noShippingMethod',
          notSplittable: 'notSplittable',
          unassignedQuantity: 'saveError',
          missingShippingMethod: 'saveError',
          emptyAddress: 'saveError',
        } as const
        addToast({
          type: 'error',
          children: t(`shipping.split.errors.${message[error.reason]}`),
        })
        return
      }
      handleError(error, t('shipping.split.errors.saveError'))
    },
  })

  const setMethod = useBffClientMutation({
    mutationKey: checkoutKeys.mutations.setShippingMethod(),
    errorMessage: t('deliveryMethod.saveError'),
    mutationFn: (request: SetSplitShippingMethodRequest) =>
      checkoutService.setSplitShippingMethod(request),
    onSuccess,
  })

  const removeSplit = useBffClientMutation({
    mutationKey: checkoutKeys.mutations.removeShippingSplit(),
    errorMessage: t('shipping.split.errors.removeError'),
    mutationFn: () => checkoutService.removeShippingSplit(),
    onSuccess: (cart) => {
      onSuccess(cart)
      void queryClient.invalidateQueries({ queryKey: shippingMethodsKeys.all })
    },
  })

  const result = <T>(outcome: { success: boolean; data?: T }) =>
    outcome.success ? (outcome.data ?? null) : null

  return {
    handleSetShippingSplit: async (request: SetShippingSplitRequest) =>
      result(await setSplit.mutateAsync(request)),
    handleSetSplitShippingMethod: async (
      request: SetSplitShippingMethodRequest
    ) => result(await setMethod.mutateAsync(request)),
    handleRemoveShippingSplit: async () =>
      result(await removeSplit.mutateAsync()),
    isPending:
      setSplit.isPending || setMethod.isPending || removeSplit.isPending,
  }
}
