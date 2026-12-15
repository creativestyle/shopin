import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { orderHistoryKeys } from '../../order-history-keys'
import { useCreateReturn } from '../use-create-return'

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) => `${ns}.${key}`,
}))

const createReturn = jest.fn()
jest.mock('../use-order-history-service', () => ({
  useOrderHistoryService: () => ({ orderHistoryService: { createReturn } }),
}))

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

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
