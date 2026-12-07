import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cartKeys } from '../../cart-keys'
import { useSetCartFields } from '../use-set-cart-fields'

const setCartFields = jest.fn()
jest.mock('../use-cart-service', () => ({
  useCartService: () => ({ cartService: { setCartFields } }),
}))

const addToast = jest.fn()
jest.mock('@/components/ui/toast', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))

function renderWithCart(queryClient: QueryClient) {
  return renderHook(() => useSetCartFields(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

it('saves the fields and puts the answered cart into the cart query', async () => {
  const cart = { id: 'cart-1', fields: { giftMessage: 'Happy birthday' } }
  setCartFields.mockResolvedValue(cart)
  const queryClient = new QueryClient()
  const { result } = renderWithCart(queryClient)

  await act(() =>
    result.current.setCartFields({ giftMessage: 'Happy birthday' })
  )

  expect(setCartFields).toHaveBeenCalledWith({
    fields: { giftMessage: 'Happy birthday' },
  })
  expect(queryClient.getQueryData(cartKeys.all)).toEqual(cart)
})

it('leaves a failed save to the slot: no toast, the cart query unchanged', async () => {
  setCartFields.mockRejectedValue(new Error('down'))
  const queryClient = new QueryClient()
  const before = { id: 'cart-1' }
  queryClient.setQueryData(cartKeys.all, before)
  const { result } = renderWithCart(queryClient)

  const outcome = await act(() =>
    result.current.setCartFields({ giftMessage: 'Happy birthday' })
  )

  expect(outcome).toMatchObject({ success: false })
  expect(addToast).not.toHaveBeenCalled()
  expect(queryClient.getQueryData(cartKeys.all)).toBe(before)
})
