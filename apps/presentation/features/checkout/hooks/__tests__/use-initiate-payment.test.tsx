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
import { CheckoutIncompleteRefusal } from '../../lib/checkout-bff-service'
import { ShippingSplitRefusal } from '../../shipping-split-error'
import { QuantityAboveStockRefusal } from '../../quantity-above-stock-error'
import { PaymentMethodNotOfferedRefusal } from '../../payment-method-not-offered-error'
import { paymentMethodsKeys } from '../../checkout-keys'

const mockInitiatePayment = jest.fn()

jest.mock('../use-checkout-service', () => ({
  useCheckoutService: () => ({
    checkoutService: { initiatePayment: mockInitiatePayment },
  }),
}))

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

const mockPush = jest.fn()

jest.mock('@/lib/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}))

// The shared mock leaves values out; here they show, so a toast can be checked for the lines it names
jest.mock('next-intl', () => ({
  useTranslations:
    (ns: string) => (key: string, values?: Record<string, unknown>) =>
      values ? `${ns}.${key} ${JSON.stringify(values)}` : `${ns}.${key}`,
  useLocale: () => 'en-US',
}))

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
    mockPush.mockReset()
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

  it('sends the shopper back to the payment step, which asks for the methods again and says why, when the method is no longer offered', async () => {
    mockInitiatePayment.mockRejectedValue(new PaymentMethodNotOfferedRefusal())
    const queryClient = new QueryClient()
    const getMethods = jest.fn().mockResolvedValue({ paymentMethods: [] })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    const payment = renderHook(() => useInitiatePayment(), { wrapper }).result
    renderHook(
      () =>
        useQuery({
          queryKey: [...paymentMethodsKeys.all, 'DE'],
          queryFn: getMethods,
        }),
      { wrapper }
    )
    await waitFor(() => expect(getMethods).toHaveBeenCalledTimes(1))

    let link: unknown
    await act(async () => {
      link = await payment.current.handleInitiatePayment()
    })

    expect(link).toBeNull()
    await waitFor(() => expect(getMethods).toHaveBeenCalledTimes(2))
    // The step it goes to takes focus, which would cut a toast off; the generic error handler is not reached
    expect(addToast).not.toHaveBeenCalled()
    expect(mockPush).toHaveBeenCalledWith('/checkout/payment', {
      scroll: false,
    })
  })

  it('reads the cart again and names the steps to complete when the BFF answers what the cart lacks', async () => {
    mockInitiatePayment.mockRejectedValue(
      new CheckoutIncompleteRefusal(['shippingMethod', 'paymentMethod'])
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
      children:
        'checkout.checkoutIncomplete {"count":2,"steps":"checkout.steps.deliveryMethod.title and checkout.steps.payment.title"}',
    })
  })

  describe('lines above their stock', () => {
    const line = (id: string, name: string, ...values: string[]) => ({
      id,
      name,
      quantity: 2,
      variantAttributes: values.map((value) => ({
        name: 'size',
        label: 'Size',
        value,
      })),
    })

    /** The hook and the cart query, whose second read answers `refetched`. */
    function renderWithCart(refetched: unknown) {
      const queryClient = new QueryClient()
      const getCart = jest
        .fn()
        .mockResolvedValueOnce({ id: 'cart-1', lineItems: [] })
        .mockResolvedValue(refetched)
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      )
      const payment = renderHook(() => useInitiatePayment(), { wrapper }).result
      const cart = renderHook(
        () => useQuery({ queryKey: cartKeys.all, queryFn: getCart }).data,
        { wrapper }
      ).result
      return { payment, cart, getCart }
    }

    it('reads the cart again, so each short line shows its stock, and names the short lines in the toast', async () => {
      mockInitiatePayment.mockRejectedValue(
        new QuantityAboveStockRefusal(['line-1', 'line-3'])
      )
      const refetched = {
        id: 'cart-1',
        lineItems: [
          line('line-1', 'Shirt'),
          line('line-2', 'Mug'),
          line('line-3', 'Cap'),
        ],
      }
      const { payment, cart, getCart } = renderWithCart(refetched)
      await waitFor(() => expect(cart.current).toBeDefined())

      let link: unknown
      await act(async () => {
        link = await payment.current.handleInitiatePayment()
      })

      expect(link).toBeNull()
      expect(getCart).toHaveBeenCalledTimes(2)
      await waitFor(() => expect(cart.current).toEqual(refetched))
      expect(addToast).toHaveBeenCalledTimes(1)
      expect(addToast).toHaveBeenCalledWith({
        type: 'info',
        children: 'checkout.quantityAboveStock {"items":"Shirt and Cap"}',
      })
    })

    it('names each short line with its variant values, two lines of one variant once', async () => {
      mockInitiatePayment.mockRejectedValue(
        new QuantityAboveStockRefusal(['line-1', 'line-2', 'line-3'])
      )
      const refetched = {
        id: 'cart-1',
        lineItems: [
          line('line-1', 'Shirt', 'Blue', 'M'),
          line('line-2', 'Shirt', 'Blue', 'L'),
          line('line-3', 'Shirt', 'Blue', 'M'),
          line('line-4', 'Shirt', 'Blue', 'S'),
        ],
      }
      const { payment, cart } = renderWithCart(refetched)
      await waitFor(() => expect(cart.current).toBeDefined())

      await act(async () => {
        await payment.current.handleInitiatePayment()
      })

      expect(addToast).toHaveBeenCalledWith({
        type: 'info',
        children:
          'checkout.quantityAboveStock {"items":"Shirt (Blue, M) and Shirt (Blue, L)"}',
      })
    })

    it('says some lines are short when the cart read again does not hold them', async () => {
      mockInitiatePayment.mockRejectedValue(
        new QuantityAboveStockRefusal(['line-9'])
      )
      const { payment, cart } = renderWithCart({
        id: 'cart-1',
        lineItems: [line('line-1', 'Shirt')],
      })
      await waitFor(() => expect(cart.current).toBeDefined())

      await act(async () => {
        await payment.current.handleInitiatePayment()
      })

      expect(addToast).toHaveBeenCalledWith({
        type: 'info',
        children: 'checkout.quantityAboveStockUnnamed',
      })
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
