import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cartKeys } from '../../cart-keys'
import { InsufficientStockError } from '@core/contracts/cart/cart'
import { SignedOutError } from '@/lib/bff/utils/signed-out'
import { useAddToCart } from '../use-add-to-cart'

const addItem = jest.fn()
jest.mock('../use-cart-service', () => ({
  useCartService: () => ({ cartService: { addItem } }),
}))

const setOpen = jest.fn()
jest.mock('../../cart-add-to-cart-modal-provider', () => ({
  useAddToCartModal: () => ({ setOpen }),
}))

const addToast = jest.fn()
jest.mock('@/components/ui/toast', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))

jest.mock('next-intl', () => ({
  useTranslations:
    (namespace: string) => (key: string, values?: Record<string, unknown>) =>
      [`${namespace}.${key}`, ...Object.values(values ?? {})].join(' '),
}))

function renderWithCart(
  queryClient: QueryClient,
  options?: Parameters<typeof useAddToCart>[0]
) {
  return renderHook(() => useAddToCart(options), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

beforeEach(() => jest.clearAllMocks())

it('tells how many are available when the add is refused for stock, and adds nothing', async () => {
  addItem.mockRejectedValue(new InsufficientStockError(2))
  const queryClient = new QueryClient()
  const before = { id: 'cart-1', itemCount: 2 }
  queryClient.setQueryData(cartKeys.all, before)
  const { result } = renderWithCart(queryClient)

  const added = await act(() =>
    result.current.handleAddToCart({ productId: 'p-1', variantId: '1' })
  )

  expect(added).toEqual({
    added: false,
    message: 'cart.errors.insufficientStock 2',
    stockChanged: true,
  })
  expect(addToast).toHaveBeenCalledWith({
    type: 'error',
    children: 'cart.errors.insufficientStock 2',
  })
  expect(setOpen).not.toHaveBeenCalled()
  expect(queryClient.getQueryData(cartKeys.all)).toBe(before)
})

it('keeps the generic message for any other failure', async () => {
  addItem.mockRejectedValue(new Error('down'))
  const { result } = renderWithCart(new QueryClient())

  const added = await act(() =>
    result.current.handleAddToCart({ productId: 'p-1', variantId: '1' })
  )

  expect(added).toEqual({
    added: false,
    message: 'cart.errors.addToCart',
    stockChanged: false,
  })
  expect(addToast).toHaveBeenCalledWith({
    type: 'error',
    children: 'cart.errors.addToCart',
  })
})

it('tells a caller showing the outcome that the shopper was signed out, not that the add failed', async () => {
  addItem.mockRejectedValue(new SignedOutError())
  const { result } = renderWithCart(new QueryClient(), { showError: false })

  const added = await act(() =>
    result.current.handleAddToCart({ productId: 'p-1', variantId: '1' })
  )

  expect(added).toEqual({
    added: false,
    message: 'account.signIn.signedOut',
    stockChanged: false,
  })
  expect(addToast).not.toHaveBeenCalled()
})

it('leaves telling the shopper to the caller when asked to show no error', async () => {
  addItem.mockRejectedValue(new InsufficientStockError(0))
  const { result } = renderWithCart(new QueryClient(), { showError: false })

  const added = await act(() =>
    result.current.handleAddToCart({ productId: 'p-1', variantId: '1' })
  )

  expect(added).toEqual({
    added: false,
    message: 'cart.errors.insufficientStock 0',
    stockChanged: true,
  })
  expect(addToast).not.toHaveBeenCalled()
})

it('answers that the line was added', async () => {
  addItem.mockResolvedValue({ id: 'cart-1' })
  const { result } = renderWithCart(new QueryClient())

  const added = await act(() =>
    result.current.handleAddToCart({ productId: 'p-1', variantId: '1' })
  )

  expect(added).toEqual({ added: true })
  expect(setOpen).toHaveBeenCalledWith(true)
})
