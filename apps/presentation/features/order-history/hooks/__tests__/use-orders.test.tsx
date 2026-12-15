import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { GetOrdersRequest } from '@core/contracts/order/order'
import { useOrders } from '../use-orders'
import { orderHistoryKeys } from '../../order-history-keys'

const getOrders = jest.fn()
jest.mock('../use-order-history-service', () => ({
  useOrderHistoryService: () => ({ orderHistoryService: { getOrders } }),
}))

/** The answer for a request: one order named by what was asked, so the cached list shows which request it is. */
const answerFor = (request: GetOrdersRequest) => ({
  orders: [{ id: JSON.stringify(request) }],
  total: 1,
  offset: request.offset ?? 0,
  limit: request.limit ?? 20,
})

function renderOrders(initialProps: Parameters<typeof useOrders>[0]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return {
    queryClient,
    ...renderHook((props) => useOrders(props), { initialProps, wrapper }),
  }
}

beforeEach(() => {
  getOrders
    .mockReset()
    .mockImplementation(async (request) => answerFor(request))
})

describe('useOrders', () => {
  it('asks for the page and the filters, and caches the answer under all of them', async () => {
    const { result, queryClient } = renderOrders({
      page: 3,
      limit: 5,
      orderNumber: '1001',
      status: 'Shipped',
    })
    const request = {
      limit: 5,
      offset: 10,
      orderNumber: '1001',
      status: 'Shipped',
    } as const

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(getOrders).toHaveBeenCalledWith(request)
    expect(queryClient.getQueryData(orderHistoryKeys.list(request))).toEqual(
      answerFor(request)
    )
  })

  it('asks again for another filter, keeping the current list until it is answered', async () => {
    const { result, rerender } = renderOrders({ status: 'Open' })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    const openOrders = result.current.orders

    let answer!: () => void
    getOrders.mockImplementationOnce(
      (request) =>
        new Promise((resolve) => {
          answer = () => resolve(answerFor(request))
        })
    )
    rerender({ status: 'Cancelled' })

    await waitFor(() => expect(getOrders).toHaveBeenCalledTimes(2))
    expect(getOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'Cancelled' })
    )
    expect(result.current).toMatchObject({
      orders: openOrders,
      isPlaceholderData: true,
      isLoading: false,
    })

    await act(async () => answer())

    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false))
    expect(result.current.orders).toEqual(
      answerFor({ offset: 0, status: 'Cancelled' }).orders
    )
  })
})
