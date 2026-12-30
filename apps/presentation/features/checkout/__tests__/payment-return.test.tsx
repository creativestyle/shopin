import type { ReactNode } from 'react'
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
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

const mockUseCart = jest.fn()
jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => mockUseCart(),
}))

// The shared mock leaves values out; here they show, so the reason can be checked for the lines it names
jest.mock('next-intl', () => ({
  useTranslations:
    (ns: string) => (key: string, values?: Record<string, unknown>) =>
      values ? `${ns}.${key} ${JSON.stringify(values)}` : `${ns}.${key}`,
  useLocale: () => 'en-US',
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
    mockUseCart.mockReset().mockReturnValue({ cart: null, isLoading: false })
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

  describe('an order refused after payment', () => {
    const cart = {
      lineItems: [
        { id: 'line-1', name: 'Shirt' },
        { id: 'line-2', name: 'Cap' },
      ],
    }
    const outOfStock = {
      reason: 'outOfStock',
      details: { lines: [{ lineItemId: 'line-2', availableQuantity: 1 }] },
    }
    const refusedWith = async (refusal?: object) => {
      mockReturnPayment.mockResolvedValue({ status: 'unordered', refusal })
      render(<PaymentReturn />)
      await screen.findByText('checkout.paymentUnordered')
      return screen.getByRole('status')
    }
    const cartLink = () =>
      screen.queryByRole('link', { name: 'checkout.backToCart' })

    it.each(['missingPrice', 'missingTaxRate', 'cartChanged'])(
      'says %s and leads back to the cart',
      async (reason) => {
        expect(await refusedWith({ reason })).toHaveTextContent(
          `checkout.orderRefused.${reason}`
        )
        expect(cartLink()).toHaveAttribute('href', '/cart')
      }
    )

    it('names the short lines, and only those', async () => {
      mockUseCart.mockReturnValue({ cart, isLoading: false })

      expect(await refusedWith(outOfStock)).toHaveTextContent(
        'checkout.quantityAboveStock {"items":"Cap"}'
      )
      expect(cartLink()).toHaveAttribute('href', '/cart')
    })

    it.each([
      ['read', cart, 'checkout.quantityAboveStock {"items":"Cap"}'],
      ['failed to read', null, 'checkout.quantityAboveStockUnnamed'],
    ])(
      'stays busy with nothing new said until the cart is %s, then says it all at once',
      async (_, read, reason) => {
        mockUseCart.mockReturnValue({ cart: null, isLoading: true })
        const answer = { status: 'unordered', refusal: outOfStock }
        mockReturnPayment.mockResolvedValue(answer)
        const { rerender } = render(<PaymentReturn />)
        await waitFor(() => expect(mockUseCart).toHaveBeenCalled())
        const status = screen.getAllByRole('status')[0]
        expect(status).toHaveAttribute('aria-busy', 'true')
        expect(status).not.toHaveTextContent('paymentUnordered')
        expect(cartLink()).not.toBeInTheDocument()

        mockUseCart.mockReturnValue({ cart: read, isLoading: false })
        rerender(<PaymentReturn />)
        expect(status).toHaveAttribute('aria-busy', 'false')
        expect(status).toHaveTextContent(`checkout.paymentUnordered${reason}`)
        expect(cartLink()).toHaveAttribute('href', '/cart')
      }
    )

    it('keeps the message and the link when a failed cart read is tried again', async () => {
      const failed = { cart: null, isLoading: false, isFetchedAfterMount: true }
      mockUseCart.mockReturnValue(failed)
      mockReturnPayment.mockResolvedValue({
        status: 'unordered',
        refusal: outOfStock,
      })
      const { rerender } = render(<PaymentReturn />)
      await screen.findByText('checkout.quantityAboveStockUnnamed')

      mockUseCart.mockReturnValue({ ...failed, isLoading: true })
      rerender(<PaymentReturn />)
      const status = screen.getAllByRole('status')[0]
      expect(status).toHaveAttribute('aria-busy', 'false')
      expect(status).toHaveTextContent(
        'checkout.paymentUnorderedcheckout.quantityAboveStockUnnamed'
      )
      expect(cartLink()).toHaveAttribute('href', '/cart')
    })

    it('leads back to the cart when the reason is not known', async () => {
      expect(await refusedWith()).not.toHaveTextContent('orderRefused')
      expect(cartLink()).toHaveAttribute('href', '/cart')
    })

    it('says the cart was already ordered, with no way back to it', async () => {
      expect(await refusedWith({ reason: 'alreadyOrdered' })).toHaveTextContent(
        'checkout.orderRefused.alreadyOrdered'
      )
      expect(cartLink()).not.toBeInTheDocument()
    })
  })
})
