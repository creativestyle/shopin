import { act, render, screen, waitFor } from '@testing-library/react'
import { addToast } from '@/components/ui/toast'
import {
  PaymentReturn,
  PENDING_POLL_ATTEMPTS,
  PENDING_POLL_MS,
} from '../payment-return'

const mockReturnPayment = jest.fn()
const mockReplace = jest.fn()

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('paymentId=pay-1&result=paid'),
}))

jest.mock('@/lib/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
}))

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ removeQueries: jest.fn() }),
}))

jest.mock('../hooks/use-checkout-service', () => ({
  useCheckoutService: () => ({
    checkoutService: { returnPayment: mockReturnPayment },
  }),
}))

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

describe('PaymentReturn', () => {
  beforeEach(() => {
    mockReturnPayment.mockReset()
    mockReplace.mockReset()
    jest.mocked(addToast).mockReset()
  })
  afterEach(() => jest.useRealTimers())

  it('asks the BFF with the payment id and the rest of the return query, and opens the confirmation when paid', async () => {
    mockReturnPayment.mockResolvedValue({ status: 'paid', orderId: 'order-1' })

    render(<PaymentReturn />)

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringMatching(/^\/checkout\/complete\?orderId=order-1&token=/)
      )
    )
    expect(mockReturnPayment).toHaveBeenCalledWith({
      paymentId: 'pay-1',
      params: { result: 'paid' },
    })
  })

  it('says the payment is being processed while pending, and opens the confirmation once paid', async () => {
    jest.useFakeTimers()
    mockReturnPayment
      .mockResolvedValueOnce({ status: 'pending' })
      .mockResolvedValueOnce({ status: 'paid', orderId: 'order-2' })

    render(<PaymentReturn />)
    await act(() => Promise.resolve())

    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentPending'
    )
    expect(mockReplace).not.toHaveBeenCalled()
    expect(addToast).not.toHaveBeenCalled()

    await act(() => jest.advanceTimersByTimeAsync(PENDING_POLL_MS))

    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringMatching(/^\/checkout\/complete\?orderId=order-2&/)
    )
  })

  it('asks again when the BFF does not answer, rather than calling the payment failed', async () => {
    jest.useFakeTimers()
    mockReturnPayment
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ status: 'paid', orderId: 'order-3' })

    render(<PaymentReturn />)
    await act(() => Promise.resolve())

    expect(addToast).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()

    await act(() => jest.advanceTimersByTimeAsync(PENDING_POLL_MS))

    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringMatching(/^\/checkout\/complete\?orderId=order-3&/)
    )
  })

  it('marks the status busy while it asks, idle once a failed answer is handled, and busy again on the next ask', async () => {
    jest.useFakeTimers()
    let fail = (_: Error) => {}
    mockReturnPayment
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockReturnValue(new Promise(() => {}))

    render(<PaymentReturn />)
    // The spinner inside is a status too
    const status = screen.getByText('checkout.processingOrder').parentElement
    expect(status).toHaveAttribute('aria-busy', 'true')

    await act(async () => fail(new Error('network')))
    expect(status).toHaveAttribute('aria-busy', 'false')
    expect(status).toHaveTextContent('checkout.processingOrder')

    await act(() => jest.advanceTimersByTimeAsync(PENDING_POLL_MS))
    expect(status).toHaveAttribute('aria-busy', 'true')
  })

  it('says the payment is unconfirmed once it stops asking', async () => {
    jest.useFakeTimers()
    mockReturnPayment.mockResolvedValue({ status: 'pending' })

    render(<PaymentReturn />)
    await act(() =>
      jest.advanceTimersByTimeAsync(PENDING_POLL_MS * PENDING_POLL_ATTEMPTS)
    )

    expect(mockReturnPayment).toHaveBeenCalledTimes(PENDING_POLL_ATTEMPTS)
    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentUnconfirmed'
    )
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('goes back to the payment step with a message when the payment failed', async () => {
    mockReturnPayment.mockResolvedValue({ status: 'failed' })

    render(<PaymentReturn />)

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/checkout/payment')
    )
    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: 'checkout.paymentFailure',
    })
  })

  it('says the payment arrived but no order was placed, and neither asks again nor sends the shopper to pay', async () => {
    jest.useFakeTimers()
    mockReturnPayment.mockResolvedValue({ status: 'unordered' })

    render(<PaymentReturn />)
    await act(() =>
      jest.advanceTimersByTimeAsync(PENDING_POLL_MS * PENDING_POLL_ATTEMPTS)
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentUnordered'
    )
    expect(mockReturnPayment).toHaveBeenCalledTimes(1)
    expect(mockReplace).not.toHaveBeenCalled()
    expect(addToast).not.toHaveBeenCalled()
  })
})
