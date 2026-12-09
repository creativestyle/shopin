import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { useInitiatePayment } from '../use-initiate-payment'

const mockInitiatePayment = jest.fn()

jest.mock('../use-checkout-service', () => ({
  useCheckoutService: () => ({
    checkoutService: { initiatePayment: mockInitiatePayment },
  }),
}))

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

/** The hook and, in another component (as the header's cart count), the cart query; the BFF has no cart any more. */
function renderInitiatePayment() {
  const queryClient = new QueryClient()
  const getCart = jest
    .fn()
    .mockResolvedValueOnce({ id: 'cart-1' })
    .mockResolvedValue(null)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  const payment = renderHook(() => useInitiatePayment(), { wrapper }).result
  const cart = renderHook(
    () => useQuery({ queryKey: cartKeys.all, queryFn: getCart }).data,
    { wrapper }
  ).result
  return { payment, cart }
}

describe('useInitiatePayment', () => {
  beforeEach(() => {
    mockInitiatePayment.mockReset()
    jest.mocked(addToast).mockReset()
  })

  it.each([
    ['404 Not Found (BFF POST /payment/initiate)'],
    ['409 Conflict (BFF POST /payment/initiate)'],
  ])(
    'drops the cart and says the order is already placed when the BFF answers %s',
    async (message) => {
      mockInitiatePayment.mockRejectedValue(new Error(message))
      const { payment, cart } = renderInitiatePayment()
      await waitFor(() => expect(cart.current).toEqual({ id: 'cart-1' }))

      let link: unknown
      await act(async () => {
        link = await payment.current.handleInitiatePayment()
      })

      expect(link).toBeNull()
      await waitFor(() => expect(cart.current).toBeNull())
      expect(addToast).toHaveBeenCalledTimes(1)
      expect(addToast).toHaveBeenCalledWith({
        type: 'info',
        children: 'checkout.orderAlreadyExists',
      })
    }
  )

  it('keeps the cart and says a payment is already being processed when the BFF answers 423', async () => {
    mockInitiatePayment.mockRejectedValue(
      new Error('423 Locked (BFF POST /payment/initiate)')
    )
    const { payment, cart } = renderInitiatePayment()
    await waitFor(() => expect(cart.current).toEqual({ id: 'cart-1' }))

    let link: unknown
    await act(async () => {
      link = await payment.current.handleInitiatePayment()
    })

    expect(link).toBeNull()
    expect(cart.current).toEqual({ id: 'cart-1' })
    expect(addToast).toHaveBeenCalledTimes(1)
    expect(addToast).toHaveBeenCalledWith({
      type: 'info',
      children: 'checkout.paymentInProgress',
    })
  })

  it('keeps the cart and shows the initiation error for any other failure', async () => {
    mockInitiatePayment.mockRejectedValue(
      new Error('500 Internal Server Error (BFF POST /payment/initiate)')
    )
    const { payment, cart } = renderInitiatePayment()
    await waitFor(() => expect(cart.current).toEqual({ id: 'cart-1' }))

    await act(async () => {
      await payment.current.handleInitiatePayment()
    })

    expect(cart.current).toEqual({ id: 'cart-1' })
    expect(addToast).toHaveBeenCalledTimes(1)
    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: 'checkout.paymentInitiationError',
    })
  })
})
