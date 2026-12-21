import type { GetOrdersRequest } from '@core/contracts/order/order'

/**
 * Query keys for order history React Query usage.
 */
export const orderHistoryKeys = {
  all: ['order-history'] as const,
  list: ({
    limit,
    offset,
    orderNumber,
    status,
    withReturns,
  }: GetOrdersRequest = {}) =>
    [
      ...orderHistoryKeys.all,
      'list',
      { limit, offset, orderNumber, status, withReturns },
    ] as const,
  detail: (orderId: string) =>
    [...orderHistoryKeys.all, 'detail', orderId] as const,
  mutations: {
    reorder: () => [...orderHistoryKeys.all, 'mutations', 'reorder'] as const,
  },
}
