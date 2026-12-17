import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { orderHistoryKeys } from '../../order-history-keys'
import { useCreateReturn } from '../use-create-return'
import { ReturnRefusedError } from '../../lib/return-refused-error'

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) => `${ns}.${key}`,
}))

const createReturn = jest.fn()
jest.mock('../use-order-history-service', () => ({
  useOrderHistoryService: () => ({ orderHistoryService: { createReturn } }),
}))

const addToast = jest.fn()
jest.mock('@/components/ui/toast', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))

const request = {
  items: [{ lineItemId: 'line-1', quantity: 1 }],
  reason: 'damaged' as const,
}

function renderWith(queryClient: QueryClient) {
  return renderHook(() => useCreateReturn('order-1'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

beforeEach(() => jest.clearAllMocks())

it('puts the answered order into its detail and reloads the order lists, which the returns filter changes', async () => {
  const order = { id: 'order-1', returnItems: [{ id: 'return-1' }] }
  createReturn.mockResolvedValue(order)
  const queryClient = new QueryClient()
  const withReturns = orderHistoryKeys.list({ withReturns: true })
  queryClient.setQueryData(withReturns, { orders: [] })
  const { result } = renderHook(() => useCreateReturn('order-1'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })

  await act(() =>
    result.current.createReturn({
      items: [{ lineItemId: 'line-1', quantity: 1 }],
      reason: 'damaged',
    })
  )

  expect(queryClient.getQueryData(orderHistoryKeys.detail('order-1'))).toBe(
    order
  )
  expect(queryClient.getQueryState(withReturns)?.isInvalidated).toBe(true)
})

it('shows no toast for a refusal, which the form explains, and reloads the order’s return options', async () => {
  createReturn.mockRejectedValue(new ReturnRefusedError('RETURN_WINDOW_CLOSED'))
  const queryClient = new QueryClient()
  queryClient.setQueryData(orderHistoryKeys.detail('order-1'), {
    id: 'order-1',
  })
  const { result } = renderWith(queryClient)

  await act(() => result.current.createReturn(request).catch(() => undefined))

  expect(addToast).not.toHaveBeenCalled()
  expect(
    queryClient.getQueryState(orderHistoryKeys.detail('order-1'))?.isInvalidated
  ).toBe(true)
})

it('shows one error toast for any other failure', async () => {
  createReturn.mockRejectedValue(new Error('500 Internal Server Error'))
  const { result } = renderWith(new QueryClient())

  await act(() => result.current.createReturn(request).catch(() => undefined))

  expect(addToast).toHaveBeenCalledTimes(1)
  expect(addToast).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'error' })
  )
})
