import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cartKeys } from '@/features/cart/cart-keys'
import { useReorder } from '../use-reorder'

jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      `${ns}.${key}${values ? ` ${Object.values(values).join(' ')}` : ''}`,
}))

const reorder = jest.fn()
jest.mock('../use-order-history-service', () => ({
  useOrderHistoryService: () => ({ orderHistoryService: { reorder } }),
}))

const setOpen = jest.fn()
const setNotice = jest.fn()
jest.mock('@/features/cart/cart-add-to-cart-modal-provider', () => ({
  useAddToCartModal: () => ({ setOpen, setNotice }),
}))

const addToast = jest.fn()
jest.mock('@/components/ui/toast', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))

function wrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
  }
}

function renderWithCart(queryClient: QueryClient) {
  return renderHook(() => useReorder(), { wrapper: wrapper(queryClient) })
}

const shirtNotSold = { name: 'Blue Shirt', reason: 'not-sold' }
const shoesOutOfStock = { name: 'Red Shoes', reason: 'out-of-stock' }

beforeEach(() => jest.clearAllMocks())

it('puts the answered cart into the cart query and opens the cart sheet', async () => {
  const cart = { id: 'cart-1', itemCount: 3 }
  reorder.mockResolvedValue({ cart, leftOut: [], addedCount: 2 })
  const queryClient = new QueryClient()
  queryClient.setQueryData(cartKeys.all, { id: 'cart-1', itemCount: 1 })
  const { result } = renderWithCart(queryClient)

  await act(() => result.current.handleReorder('order-1'))

  expect(reorder).toHaveBeenCalledWith('order-1')
  expect(queryClient.getQueryData(cartKeys.all)).toEqual(cart)
  expect(setNotice).toHaveBeenCalledWith({
    message: 'orderHistory.orderAgain.added',
  })
  expect(setOpen).toHaveBeenCalledWith(true)
  expect(addToast).not.toHaveBeenCalled()
})

it('names the lines left out, with their reason, in the opened cart sheet', async () => {
  reorder.mockResolvedValue({
    cart: { id: 'cart-1', itemCount: 2 },
    leftOut: [shirtNotSold, shoesOutOfStock],
    addedCount: 1,
  })
  const { result } = renderWithCart(new QueryClient())

  await act(() => result.current.handleReorder('order-1'))

  expect(setNotice).toHaveBeenCalledWith({
    message: 'orderHistory.orderAgain.added',
    notAdded: {
      message: 'orderHistory.orderAgain.notAdded',
      lines: [
        'orderHistory.orderAgain.leftOutLine Blue Shirt orderHistory.orderAgain.reasons.not-sold',
        'orderHistory.orderAgain.leftOutLine Red Shoes orderHistory.orderAgain.reasons.out-of-stock',
      ],
    },
  })
  expect(setOpen).toHaveBeenCalledWith(true)
})

it('tells the shopper with a toast, and keeps the cart closed, when no line was added', async () => {
  // The cart already held a line, so its count says nothing about this reorder
  reorder.mockResolvedValue({
    cart: { id: 'cart-1', itemCount: 4 },
    leftOut: [shirtNotSold],
    addedCount: 0,
  })
  const { result } = renderWithCart(new QueryClient())

  await act(() => result.current.handleReorder('order-1'))

  expect(addToast).toHaveBeenCalledWith({
    type: 'warning',
    children:
      'orderHistory.orderAgain.noneAdded orderHistory.orderAgain.leftOutLine Blue Shirt orderHistory.orderAgain.reasons.not-sold',
  })
  expect(setOpen).not.toHaveBeenCalled()
  expect(setNotice).not.toHaveBeenCalled()
})

it('reports an unknown order with a toast and refreshes the cart', async () => {
  reorder.mockRejectedValue(new Error('404 Not Found (BFF POST /order/x)'))
  const queryClient = new QueryClient()
  queryClient.setQueryData(cartKeys.all, { id: 'cart-1', itemCount: 1 })
  const { result } = renderWithCart(queryClient)

  const outcome = await act(() => result.current.handleReorder('order-1'))

  expect(outcome).toMatchObject({ success: false })
  expect(addToast).toHaveBeenCalledWith({
    type: 'error',
    children: 'orderHistory.orderAgain.notFound',
  })
  expect(queryClient.getQueryState(cartKeys.all)?.isInvalidated).toBe(true)
  expect(setOpen).not.toHaveBeenCalled()
})

it('reports any other failure with the generic error toast and refreshes the cart', async () => {
  reorder.mockRejectedValue(new Error('500 Internal Server Error'))
  const queryClient = new QueryClient()
  queryClient.setQueryData(cartKeys.all, { id: 'cart-1', itemCount: 1 })
  const { result } = renderWithCart(queryClient)

  await act(() => result.current.handleReorder('order-1'))

  expect(addToast).toHaveBeenCalledWith({
    type: 'error',
    children: 'orderHistory.orderAgain.error',
  })
  expect(queryClient.getQueryState(cartKeys.all)?.isInvalidated).toBe(true)
  expect(setOpen).not.toHaveBeenCalled()
})

it("reports a running reorder to every order's hook, not only the one that started it", async () => {
  let answer: (value: unknown) => void = () => {}
  reorder.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const queryClient = new QueryClient()
  const first = renderWithCart(queryClient)
  const second = renderWithCart(queryClient)

  let reordering: Promise<unknown> = Promise.resolve()
  act(() => {
    reordering = first.result.current.handleReorder('order-1')
  })

  await waitFor(() => expect(second.result.current.isAnyPending).toBe(true))
  expect(second.result.current.isPending).toBe(false)
  expect(first.result.current.isPending).toBe(true)

  await act(async () => {
    answer({ cart: { id: 'cart-1', itemCount: 1 }, leftOut: [], addedCount: 1 })
    await reordering
  })

  await waitFor(() => expect(second.result.current.isAnyPending).toBe(false))
})
