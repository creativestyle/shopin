'use client'

import { useQueryClient } from '@tanstack/react-query'
import type { SetCartFieldsRequest } from '@core/contracts/cart/cart'
import { useBffClientMutation } from '@/lib/bff/utils/mutations'
import { useCartService } from './use-cart-service'
import { cartKeys } from '../cart-keys'

/** Saves cart fields from a `CartExtra` slot; a null value removes one. The slot shows its own errors. */
export function useSetCartFields() {
  const { cartService } = useCartService()
  const queryClient = useQueryClient()

  const mutation = useBffClientMutation({
    mutationKey: cartKeys.mutations.setFields(),
    errorMessage: null,
    mutationFn: (fields: SetCartFieldsRequest['fields']) =>
      cartService.setCartFields({ fields }),
    onSuccess: async (data) => {
      await queryClient.cancelQueries({ queryKey: cartKeys.all, exact: true })
      queryClient.setQueryData(cartKeys.all, data)
    },
  })

  return {
    setCartFields: mutation.mutateAsync,
    isPending: mutation.isPending,
  }
}
