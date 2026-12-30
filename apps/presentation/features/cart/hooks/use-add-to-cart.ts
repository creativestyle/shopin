'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useCartService } from './use-cart-service'
import { useAddToCartModal } from '../cart-add-to-cart-modal-provider'
import {
  useBffClientMutation,
  useMutationErrorHandler,
} from '@/lib/bff/utils/mutations'
import { useTranslations } from 'next-intl'
import { cartKeys } from '../cart-keys'
import { InsufficientStockError } from '@core/contracts/cart/cart'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { SignedOutError } from '@/lib/bff/utils/signed-out'

/** A refused add: the message the shopper is told, and whether it was refused for stock (the shown stock is stale). */
export type AddToCartOutcome =
  | { added: true }
  | { added: false; message: string; stockChanged: boolean }

/** `showError: false` leaves telling the shopper to the caller, e.g. inside a dialog that hides the toasts. */
export function useAddToCart({ showError = true } = {}) {
  const { cartService } = useCartService()
  const queryClient = useQueryClient()
  const { setOpen } = useAddToCartModal()
  const tCart = useTranslations('cart.errors')
  const tCommon = useTranslations('common')
  const tSignIn = useTranslations('account.signIn')
  const handleError = useMutationErrorHandler()

  const messageFor = (error: unknown) =>
    error instanceof InsufficientStockError
      ? tCart('insufficientStock', { count: error.availableQuantity })
      : error instanceof RateLimitError
        ? tCommon('errors.tooManyRequests')
        : error instanceof SignedOutError
          ? tSignIn('signedOut')
          : tCart('addToCart')

  const mutation = useBffClientMutation({
    mutationKey: cartKeys.mutations.add(),
    errorMessage: null,
    onError: (error) => {
      if (showError) {
        handleError(error, messageFor(error))
      }
    },
    mutationFn: async ({
      productId,
      variantId,
      quantity,
    }: {
      productId: string
      variantId?: string
      quantity: number
    }) => {
      return await cartService.addItem({
        productId,
        variantId,
        quantity,
      })
    },
    onSuccess: async (data) => {
      await queryClient.cancelQueries({ queryKey: cartKeys.all, exact: true })
      queryClient.setQueryData(cartKeys.all, data)
      setOpen(true)
    },
  })

  const handleAddToCart = async (params: {
    productId: string
    quantity?: number
    variantId?: string
  }): Promise<AddToCartOutcome> => {
    const result = await mutation.mutateAsync({
      ...params,
      quantity: params.quantity ?? 1,
    })
    return result.success
      ? { added: true }
      : {
          added: false,
          message: messageFor(result.error),
          stockChanged: result.error instanceof InsufficientStockError,
        }
  }

  return {
    handleAddToCart,
    isPending: mutation.isPending,
  }
}
