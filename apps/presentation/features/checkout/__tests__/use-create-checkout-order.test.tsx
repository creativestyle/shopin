import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useCreateCheckoutOrder } from '../hooks/use-create-checkout-order'

const mockPush = jest.fn()
const mockCreateOrder = jest.fn()

jest.mock('@/lib/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}))

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: { id: 'cart-1' } }),
}))

jest.mock('@/features/order/use-order-service', () => ({
  useOrderService: () => ({
    orderService: { createOrder: mockCreateOrder },
  }),
}))

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

describe('useCreateCheckoutOrder', () => {
  beforeEach(() => {
    mockPush.mockReset()
    mockCreateOrder.mockReset()
  })

  it('sends an unpaid cart back to the review step to pay again', async () => {
    mockCreateOrder.mockRejectedValue(
      new Error('402 Payment Required (BFF POST /order)')
    )
    const { result } = renderHook(() => useCreateCheckoutOrder(), { wrapper })

    result.current.createOrder()

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        '/checkout/review?paymentFailed=true'
      )
    )
  })
})
