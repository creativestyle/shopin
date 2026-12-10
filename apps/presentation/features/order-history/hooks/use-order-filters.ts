'use client'

import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import {
  SEARCH_PARAM_ORDER_NUMBER,
  SEARCH_PARAM_ORDER_STATUS,
  SEARCH_PARAM_PAGE,
} from '@config/constants'
import {
  ORDER_NUMBER_FILTER_MAX_LENGTH,
  OrderStateSchema,
  type OrderState,
} from '@core/contracts/order/order'

/** The order list's page and filters, kept in the URL; a value the BFF would refuse is left out. */
export function useOrderFilters() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const rawNumber = searchParams.get(SEARCH_PARAM_ORDER_NUMBER)?.trim() ?? ''
  const orderNumber =
    rawNumber && rawNumber.length <= ORDER_NUMBER_FILTER_MAX_LENGTH
      ? rawNumber
      : undefined
  const status = OrderStateSchema.safeParse(
    searchParams.get(SEARCH_PARAM_ORDER_STATUS)
  ).data
  const page = Math.max(1, Number(searchParams.get(SEARCH_PARAM_PAGE)) || 1)

  const navigate = (update: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString())
    update(params)
    const query = params.toString()
    router.push(query ? `${pathname}?${query}` : pathname)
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
    page,
    hasFilters: Boolean(orderNumber || status),
    setOrderNumber: (value: string | undefined) =>
      setParam(SEARCH_PARAM_ORDER_NUMBER, value?.trim() || undefined),
    setStatus: (value: OrderState | undefined) =>
      setParam(SEARCH_PARAM_ORDER_STATUS, value),
    clearFilters: () =>
      navigate((params) => {
        params.delete(SEARCH_PARAM_PAGE)
        params.delete(SEARCH_PARAM_ORDER_NUMBER)
        params.delete(SEARCH_PARAM_ORDER_STATUS)
      }),
    goToPage: (target: number) =>
      navigate((params) => {
        if (target <= 1) {
          params.delete(SEARCH_PARAM_PAGE)
        } else {
          params.set(SEARCH_PARAM_PAGE, String(target))
        }
      }),
  }
}
