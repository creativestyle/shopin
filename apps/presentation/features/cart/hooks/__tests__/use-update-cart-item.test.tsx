import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cartKeys } from '../../cart-keys'
import { useUpdateCartItem } from '../use-update-cart-item'

const updateItem = jest.fn()
jest.mock('../use-cart-service', () => ({
  useCartService: () => ({ cartService: { updateItem } }),
}))

const addToast = jest.fn()
jest.mock('@/components/ui/toast', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))

function renderWithCart(queryClient: QueryClient) {
  return renderHook(() => useUpdateCartItem(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

beforeEach(() => jest.clearAllMocks())

it('sends the new quantity and puts the answered cart into the cart query', async () => {
  const cart = { id: 'cart-1', itemCount: 3 }
  updateItem.mockResolvedValue(cart)
  const queryClient = new QueryClient()
  const { result } = renderWithCart(queryClient)

  await act(() =>
    result.current.handleUpdate({ lineItemId: 'li-1', quantity: 3 })
  )

  expect(updateItem).toHaveBeenCalledWith({ lineItemId: 'li-1', quantity: 3 })
  expect(queryClient.getQueryData(cartKeys.all)).toEqual(cart)
})

it('reports a failed update with a toast and leaves the cart query unchanged', async () => {
  updateItem.mockRejectedValue(new Error('down'))
  const queryClient = new QueryClient()
  const before = { id: 'cart-1', itemCount: 1 }
  queryClient.setQueryData(cartKeys.all, before)
  const { result } = renderWithCart(queryClient)

  const outcome = await act(() =>
    result.current.handleUpdate({ lineItemId: 'li-1', quantity: 3 })
  )

  expect(outcome).toMatchObject({ success: false })
  expect(addToast).toHaveBeenCalledWith({
    type: 'error',
    children: 'cart.errors.updateItem',
  })
  expect(queryClient.getQueryData(cartKeys.all)).toBe(before)
})
