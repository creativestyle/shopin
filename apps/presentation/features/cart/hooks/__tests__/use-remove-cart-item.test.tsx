import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cartKeys } from '../../cart-keys'
import { useRemoveCartItem } from '../use-remove-cart-item'

const removeItem = jest.fn()
jest.mock('../use-cart-service', () => ({
  useCartService: () => ({ cartService: { removeItem } }),
}))

const addToast = jest.fn()
jest.mock('@/components/ui/toast', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))

function renderWithCart(queryClient: QueryClient) {
  return renderHook(() => useRemoveCartItem(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

beforeEach(() => jest.clearAllMocks())

it('removes the line and puts the answered cart into the cart query', async () => {
  const cart = { id: 'cart-1', itemCount: 0, lineItems: [] }
  removeItem.mockResolvedValue(cart)
  const queryClient = new QueryClient()
  const { result } = renderWithCart(queryClient)

  await act(() => result.current.handleRemove({ lineItemId: 'li-1' }))

  expect(removeItem).toHaveBeenCalledWith({ lineItemId: 'li-1' })
  expect(queryClient.getQueryData(cartKeys.all)).toEqual(cart)
})

it('reports a failed removal with a toast and leaves the cart query unchanged', async () => {
  removeItem.mockRejectedValue(new Error('down'))
  const queryClient = new QueryClient()
  const before = { id: 'cart-1', itemCount: 1 }
  queryClient.setQueryData(cartKeys.all, before)
  const { result } = renderWithCart(queryClient)

  const outcome = await act(() =>
    result.current.handleRemove({ lineItemId: 'li-1' })
  )

  expect(outcome).toMatchObject({ success: false })
  expect(addToast).toHaveBeenCalledWith({
    type: 'error',
    children: 'cart.errors.removeItem',
  })
  expect(queryClient.getQueryData(cartKeys.all)).toBe(before)
})
