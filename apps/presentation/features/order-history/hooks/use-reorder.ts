'use client'

import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import type { ReorderLeftOutLine } from '@core/contracts/order/order'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { useAddToCartModal } from '@/features/cart/cart-add-to-cart-modal-provider'
import { HttpError } from '@/lib/error-utils'
import {
  useBffClientMutation,
  useMutationErrorHandler,
} from '@/lib/bff/utils/mutations'
import { useOrderHistoryService } from './use-order-history-service'
import { orderHistoryKeys } from '../order-history-keys'

/** Puts an order's still-sold lines into the cart and opens the cart sheet, naming the lines left out. */
export function useReorder() {
  const { orderHistoryService } = useOrderHistoryService()
  const queryClient = useQueryClient()
  const { setOpen } = useAddToCartModal()
  const handleError = useMutationErrorHandler()
  const t = useTranslations('orderHistory.orderAgain')

  const describe = ({ name, reason }: ReorderLeftOutLine) =>
    t('leftOutLine', { name, reason: t(`reasons.${reason}`) })

  const mutation = useBffClientMutation({
    mutationKey: orderHistoryKeys.mutations.reorder(),
    errorMessage: null,
    mutationFn: async (orderId: string) => {
      return await orderHistoryService.reorder(orderId)
    },
    onSuccess: async ({ cart, leftOut, addedCount }) => {
      await queryClient.cancelQueries({ queryKey: cartKeys.all, exact: true })
      queryClient.setQueryData(cartKeys.all, cart)

      const lines = leftOut.map(describe)
      if (addedCount === 0) {
        // Open until dismissed: the list takes a while to read
        addToast({
          type: 'warning',
          id: 'reorder-none-added',
          duration: Infinity,
          children: t('noneAdded', { lines: lines.join(', ') }),
        })
        return
      }

      setOpen(
        true,
        lines.length > 0
          ? {
              message: t('addedAvailable'),
              notAdded: { message: t('notAdded'), lines },
            }
          : { message: t('added') }
      )
    },
    onError: async (error) => {
      if (HttpError.hasStatusCode(error, 404)) {
        addToast({ type: 'error', children: t('notFound') })
      } else {
        handleError(error, t('error'))
      }
      // A failed reorder may still have added some lines
      await queryClient.invalidateQueries({ queryKey: cartKeys.all })
    },
  })

  // One reorder at a time: parallel ones race on the cart
  const isAnyPending =
    useIsMutating({ mutationKey: orderHistoryKeys.mutations.reorder() }) > 0

  const handleReorder = async (orderId: string) => {
    return await mutation.mutateAsync(orderId)
  }

  return {
    handleReorder,
    isPending: mutation.isPending,
    isAnyPending,
  }
}
