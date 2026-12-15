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

export function useAddToCart() {
  const { cartService } = useCartService()
  const queryClient = useQueryClient()
  const { setOpen } = useAddToCartModal()
  const tCart = useTranslations('cart.errors')
  const handleError = useMutationErrorHandler()

  const mutation = useBffClientMutation({
    mutationKey: cartKeys.mutations.add(),
    errorMessage: null,
    onError: (error) =>
      handleError(
        error,
        error instanceof InsufficientStockError
          ? tCart('insufficientStock', { count: error.availableQuantity })
          : tCart('addToCart')
      ),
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

  /** Whether the line was added; a refusal was already shown to the shopper. */
  const handleAddToCart = async (params: {
    productId: string
    quantity?: number
    variantId?: string
  }): Promise<boolean> => {
    const { success } = await mutation.mutateAsync({
      ...params,
      quantity: params.quantity ?? 1,
    })
    return success
  }

  return {
    handleAddToCart,
    isPending: mutation.isPending,
  }
}
