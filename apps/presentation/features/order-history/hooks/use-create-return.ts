'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import type { CreateReturnRequest } from '@core/contracts/order/return'
import { addToast } from '@/components/ui/toast'
import {
  useBffClientMutation,
  useMutationErrorHandler,
} from '@/lib/bff/utils/mutations'
import { useOrderHistoryService } from './use-order-history-service'
import { orderHistoryKeys } from '../order-history-keys'
import { ReturnRefusedError } from '../lib/return-refused-error'

export function useCreateReturn(orderId: string) {
  const { orderHistoryService } = useOrderHistoryService()
  const queryClient = useQueryClient()
  const t = useTranslations('orderHistory.returns')
  const handleError = useMutationErrorHandler()

  const mutation = useBffClientMutation({
    mutationFn: (request: CreateReturnRequest) =>
      orderHistoryService.createReturn(orderId, request),
    // A refusal is explained in the form, anything else as a toast
    errorMessage: null,
    onError: (error) => {
      if (error instanceof ReturnRefusedError) {
        // The order changed since it was read: reload its options next to the message
        void queryClient.invalidateQueries({
          queryKey: orderHistoryKeys.detail(orderId),
        })
      } else {
        handleError(error, t('error'))
      }
    },
    onSuccess: (order) => {
      queryClient.setQueryData(orderHistoryKeys.detail(orderId), order)
      void queryClient.invalidateQueries({
        queryKey: [...orderHistoryKeys.all, 'list'],
      })
      addToast({ type: 'success', children: t('success') })
    },
  })

  return {
    createReturn: mutation.mutateAsync,
    isPending: mutation.isPending,
  }
}
