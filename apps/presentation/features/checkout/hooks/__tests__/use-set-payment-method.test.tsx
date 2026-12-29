import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { paymentMethodsKeys } from '../../checkout-keys'
import { useSetPaymentMethod } from '../use-set-payment-method'

const mockSetPaymentMethod = jest.fn()

jest.mock('../use-checkout-service', () => ({
  useCheckoutService: () => ({
    checkoutService: { setPaymentMethod: mockSetPaymentMethod },
  }),
}))

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

const request = {
  paymentMethodId: 'invoice',
  provider: 'psp',
  paymentMethodName: 'Invoice',
}

/** The hook and, as on the payment step, the methods query of the cart. */
function renderSetPaymentMethod() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const getMethods = jest.fn().mockResolvedValue({ paymentMethods: [] })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  const setMethod = renderHook(() => useSetPaymentMethod(), { wrapper }).result
  renderHook(
    () =>
      useQuery({
        queryKey: [...paymentMethodsKeys.all, 'DE'],
        queryFn: getMethods,
      }),
    { wrapper }
  )
  return { setMethod, getMethods }
}

describe('useSetPaymentMethod', () => {
  beforeEach(() => {
    mockSetPaymentMethod.mockReset()
    jest.mocked(addToast).mockReset()
  })

  it('asks for the methods again when the save is refused, and still says it failed', async () => {
    mockSetPaymentMethod.mockRejectedValue(
      new Error('400 Bad Request (BFF PUT /payment/method)')
    )
    const { setMethod, getMethods } = renderSetPaymentMethod()
    await waitFor(() => expect(getMethods).toHaveBeenCalledTimes(1))

    let cart: unknown
    await act(async () => {
      cart = await setMethod.current.handleSetPaymentMethod(request)
    })

    expect(cart).toBeNull()
    await waitFor(() => expect(getMethods).toHaveBeenCalledTimes(2))
    expect(addToast).toHaveBeenCalledTimes(1)
    expect(jest.mocked(addToast).mock.calls[0]?.[0]).toMatchObject({
      type: 'error',
    })
  })

  it('does not ask for the methods again after a save', async () => {
    mockSetPaymentMethod.mockResolvedValue({ id: 'cart-1' })
    const { setMethod, getMethods } = renderSetPaymentMethod()
    await waitFor(() => expect(getMethods).toHaveBeenCalledTimes(1))

    await act(async () => {
      await setMethod.current.handleSetPaymentMethod(request)
    })

    expect(getMethods).toHaveBeenCalledTimes(1)
  })
})
