'use client'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  DEFAULT_ORDER_PAGE_SIZE,
  type OrderState,
} from '@core/contracts/order/order'
import { useOrderHistoryService } from './use-order-history-service'
import { orderHistoryKeys } from '../order-history-keys'

interface UseOrdersOptions {
  limit?: number
  page?: number
  orderNumber?: string
  status?: OrderState
  withReturns?: boolean
  enabled?: boolean
}

export function useOrders(options: UseOrdersOptions = {}) {
  const {
    limit,
    page = 1,
    orderNumber,
    status,
    withReturns,
    enabled = true,
  } = options
  const { orderHistoryService } = useOrderHistoryService()

  const offset = (page - 1) * (limit ?? DEFAULT_ORDER_PAGE_SIZE)
  const request = { limit, offset, orderNumber, status, withReturns }

  const queryFn = async () => {
    return await orderHistoryService.getOrders(request)
  }

  const {
    data: ordersData,
    isLoading,
    isPlaceholderData,
    error,
  } = useQuery({
    queryKey: orderHistoryKeys.list(request),
    queryFn,
    enabled,
    // Another page or filter keeps the current list on screen until it loads
    placeholderData: keepPreviousData,
  })

  return {
    orders: ordersData?.orders ?? [],
    total: ordersData?.total ?? 0,
    offset: ordersData?.offset ?? offset,
    limit: ordersData?.limit ?? DEFAULT_ORDER_PAGE_SIZE,
    isLoading,
    // Still the previous page's or filter's list
    isPlaceholderData,
    error,
  }
}
