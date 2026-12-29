import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { PaymentMethodsResponse } from '@core/contracts/cart/payment-method'
import { usePaymentMethods } from '../use-payment-methods'

const mockGetPaymentMethods = jest.fn<Promise<PaymentMethodsResponse>, []>()

jest.mock('../use-checkout-service', () => ({
  useCheckoutService: () => ({
    checkoutService: { getPaymentMethods: mockGetPaymentMethods },
  }),
}))

const answer = (...ids: string[]): PaymentMethodsResponse => ({
  paymentMethods: ids.map((id) => ({
    id,
    name: id,
    method: 'card',
    provider: 'psp',
  })),
})

const cart = ({
  country = 'DE',
  cents = 1990,
  currency = 'EUR',
  discounted,
  version = 1,
}: {
  country?: string
  cents?: number
  currency?: string
  discounted?: number
  version?: number
} = {}) =>
  ({
    id: 'cart-1',
    version,
    billingAddress: { country },
    grandTotal: {
      regularPriceInCents: cents,
      discountedPriceInCents: discounted,
      currency,
    },
  }) as unknown as CartResponse

function renderMethods(initial: CartResponse | null) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return renderHook(
    ({ forCart }: { forCart: CartResponse | null }) =>
      usePaymentMethods(forCart),
    { wrapper, initialProps: { forCart: initial } }
  )
}

describe('usePaymentMethods', () => {
  beforeEach(() => {
    mockGetPaymentMethods.mockReset()
  })

  it('asks again when the billing country changes, keeping the last list until the answer', async () => {
    let answerFrance: (value: PaymentMethodsResponse) => void = () => {}
    mockGetPaymentMethods
      .mockResolvedValueOnce(answer('invoice', 'prepayment'))
      .mockImplementationOnce(
        () => new Promise((resolve) => (answerFrance = resolve))
      )
    const { result, rerender } = renderMethods(cart())
    await waitFor(() =>
      expect(result.current.data).toEqual(answer('invoice', 'prepayment'))
    )

    rerender({ forCart: cart({ country: 'FR' }) })

    await waitFor(() => expect(mockGetPaymentMethods).toHaveBeenCalledTimes(2))
    expect(result.current.data).toEqual(answer('invoice', 'prepayment'))
    expect(result.current.isPlaceholderData).toBe(true)
    answerFrance(answer('prepayment'))
    await waitFor(() =>
      expect(result.current.data).toEqual(answer('prepayment'))
    )
    expect(result.current.isPlaceholderData).toBe(false)
  })

  it.each([
    ['its total', { cents: 2990 }],
    ['its discounted total', { discounted: 990 }],
    ['its currency', { currency: 'USD' }],
  ])('asks again when %s changes', async (_, change) => {
    mockGetPaymentMethods.mockResolvedValue(answer('invoice'))
    const { result, rerender } = renderMethods(cart())
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    rerender({ forCart: cart(change) })

    await waitFor(() => expect(mockGetPaymentMethods).toHaveBeenCalledTimes(2))
  })

  it('does not ask again for a cart change that leaves its billing country and total alone', async () => {
    mockGetPaymentMethods.mockResolvedValue(answer('invoice'))
    const { result, rerender } = renderMethods(cart())
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    rerender({ forCart: cart({ version: 2 }) })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

    expect(mockGetPaymentMethods).toHaveBeenCalledTimes(1)
  })

  it('asks nothing without a cart', () => {
    const { result } = renderMethods(null)

    expect(result.current.fetchStatus).toBe('idle')
    expect(mockGetPaymentMethods).not.toHaveBeenCalled()
  })
})
