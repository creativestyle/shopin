import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { PromoCodeError } from '@/features/cart/promo-code-error'
import { useInitiatePayment } from '../use-initiate-payment'
import { ShippingSplitRefusal } from '../../shipping-split-error'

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
    // Answers a while later, so a view emptied while it waits would render
    .mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(null), 20))
    )
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  const payment = renderHook(() => useInitiatePayment(), { wrapper }).result
  // Every value the cart view rendered, to tell a refetch (keeps the data) from a reset (empties it first)
  const seen: unknown[] = []
  const cart = renderHook(
    () => {
      const { data } = useQuery({ queryKey: cartKeys.all, queryFn: getCart })
      seen.push(data)
      return data
    },
    { wrapper }
  ).result
  return { payment, cart, seen }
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

  it('reads the cart again and says what is incomplete when a quantity of a split cart has no address', async () => {
    mockInitiatePayment.mockRejectedValue(
      new ShippingSplitRefusal('unassignedQuantity')
    )
    const { payment, cart } = renderInitiatePayment()
    await waitFor(() => expect(cart.current).toEqual({ id: 'cart-1' }))

    let link: unknown
    await act(async () => {
      link = await payment.current.handleInitiatePayment()
    })

    expect(link).toBeNull()
    // The second read answers null: the cart query was asked again
    await waitFor(() => expect(cart.current).toBeNull())
    expect(addToast).toHaveBeenCalledTimes(1)
    expect(addToast).toHaveBeenCalledWith({
      type: 'info',
      children: 'checkout.shippingSplitIncomplete',
    })
  })

  it('reads the cart again, keeping it on screen, and says the promo code no longer applies when the BFF refuses it', async () => {
    mockInitiatePayment.mockRejectedValue(new PromoCodeError('outOfPeriod'))
    const { payment, cart, seen } = renderInitiatePayment()
    await waitFor(() => expect(cart.current).toEqual({ id: 'cart-1' }))

    let link: unknown
    await act(async () => {
      link = await payment.current.handleInitiatePayment()
    })

    expect(link).toBeNull()
    // The second read answers null: the cart query was asked again, without going empty (loading) in between
    await waitFor(() => expect(cart.current).toBeNull())
    const loaded = seen.findIndex((value) => value !== undefined)
    expect(seen.slice(loaded)).not.toContain(undefined)
    expect(addToast).toHaveBeenCalledTimes(1)
    expect(addToast).toHaveBeenCalledWith({
      type: 'info',
      children: 'checkout.promoCodeNoLongerApplies',
    })
  })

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
