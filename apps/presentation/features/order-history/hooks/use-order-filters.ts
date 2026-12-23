'use client'

import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import {
  SEARCH_PARAM_ORDER_NUMBER,
  SEARCH_PARAM_ORDER_STATUS,
  SEARCH_PARAM_ORDER_WITH_RETURNS,
  SEARCH_PARAM_PAGE,
} from '@config/constants'
import {
  DEFAULT_ORDER_PAGE_SIZE,
  GetOrdersRequestSchema,
  OrderStateSchema,
  type OrderState,
} from '@core/contracts/order/order'
import { useStoreConfig } from '@/features/store-config/store-config-provider'

/** A whole page of 1 or more whose offset the BFF takes; anything else is page 1. */
function parsePage(value: string | null) {
  const page = Number(value)
  const offset = (page - 1) * DEFAULT_ORDER_PAGE_SIZE
  const isTaken =
    Number.isInteger(page) &&
    GetOrdersRequestSchema.shape.offset.safeParse(offset).success
  return isTaken ? page : 1
}

/** The order list's page and filters, kept in the URL; a value the BFF would refuse is left out. */
export function useOrderFilters() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const { storeConfig } = useStoreConfig()
  const returnsOn = Boolean(storeConfig.returns)

  const orderNumber = GetOrdersRequestSchema.shape.orderNumber.safeParse(
    searchParams.get(SEARCH_PARAM_ORDER_NUMBER) ?? undefined
  ).data
  const status = OrderStateSchema.safeParse(
    searchParams.get(SEARCH_PARAM_ORDER_STATUS)
  ).data
  // Only while returns are on: no control to clear it otherwise
  const withReturns =
    returnsOn && searchParams.get(SEARCH_PARAM_ORDER_WITH_RETURNS) === 'true'
  const page = parsePage(searchParams.get(SEARCH_PARAM_PAGE))

  const navigate = (
    update: (params: URLSearchParams) => void,
    { replace = false } = {}
  ) => {
    const params = new URLSearchParams(searchParams.toString())
    update(params)
    const query = params.toString()
    const href = query ? `${pathname}?${query}` : pathname
    if (replace) {
      router.replace(href)
    } else {
      router.push(href)
    }
  }

  // A changed filter starts again at page 1
  const setParam = (name: string, value: string | undefined) =>
    navigate((params) => {
      params.delete(SEARCH_PARAM_PAGE)
      if (value) {
        params.set(name, value)
      } else {
        params.delete(name)
      }
    })

  return {
    orderNumber,
    status,
    withReturns,
    returnsOn,
    page,
    hasFilters: Boolean(orderNumber || status || withReturns),
    setOrderNumber: (value: string | undefined) =>
      setParam(SEARCH_PARAM_ORDER_NUMBER, value?.trim() || undefined),
    setStatus: (value: OrderState | undefined) =>
      setParam(SEARCH_PARAM_ORDER_STATUS, value),
    setWithReturns: (value: boolean) =>
      setParam(SEARCH_PARAM_ORDER_WITH_RETURNS, value ? 'true' : undefined),
    clearFilters: () =>
      navigate((params) => {
        params.delete(SEARCH_PARAM_PAGE)
        params.delete(SEARCH_PARAM_ORDER_NUMBER)
        params.delete(SEARCH_PARAM_ORDER_STATUS)
        params.delete(SEARCH_PARAM_ORDER_WITH_RETURNS)
      }),
    /** `replace`: corrects the URL without a history entry, e.g. a page past the last one. */
    goToPage: (target: number, options?: { replace?: boolean }) =>
      navigate((params) => {
        if (target <= 1) {
          params.delete(SEARCH_PARAM_PAGE)
        } else {
          params.set(SEARCH_PARAM_PAGE, String(target))
        }
      }, options),
  }
}
