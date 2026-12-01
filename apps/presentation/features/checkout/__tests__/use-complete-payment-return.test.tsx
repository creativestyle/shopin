/**
 * Where the shopper goes after the payment return (issue #345, criterion 18): a payment that did not go through
 * (no order) goes back to the review step with the payment-failed message; a paid one shows the order confirmation.
 */
import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PaymentReturnResponse } from '@core/contracts/cart/payment-method'
import { useCompletePaymentReturn } from '../hooks/use-complete-payment-return'

const mockPush = jest.fn()
const mockCompletePaymentReturn = jest.fn<
  Promise<PaymentReturnResponse>,
  [unknown]
>()

jest.mock('@/lib/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}))
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))
jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))
jest.mock('../hooks/use-checkout-service', () => ({
  useCheckoutService: () => ({
    checkoutService: { completePaymentReturn: mockCompletePaymentReturn },
  }),
}))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

async function returnWith(result: PaymentReturnResponse) {
  mockCompletePaymentReturn.mockResolvedValue(result)
  const { result: hook } = renderHook(() => useCompletePaymentReturn(), {
    wrapper,
  })
  act(() => hook.current.completePaymentReturn({} as never))
  await waitFor(() => expect(mockPush).toHaveBeenCalled())
}

beforeEach(() => {
  mockPush.mockReset()
  mockCompletePaymentReturn.mockReset()
  sessionStorage.clear()
})

it.each(['failed', 'cancelled', 'pending'] as const)(
  'a %s payment (no order) goes back to the review step with the payment-failed message',
  async (status) => {
    await returnWith({ status } as PaymentReturnResponse)
    expect(mockPush).toHaveBeenCalledTimes(1)
    expect(mockPush).toHaveBeenCalledWith('/checkout/review?paymentFailed=true')
  }
)

it('a paid payment with an order shows the order confirmation', async () => {
  await returnWith({ status: 'paid', orderId: 'o-1' } as PaymentReturnResponse)
  expect(mockPush).toHaveBeenCalledTimes(1)
  expect(mockPush.mock.calls[0]![0]).toMatch(
    /^\/checkout\/complete\?orderId=o-1&token=[^&]+$/
  )
})
