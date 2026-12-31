import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { act, render, screen, waitFor } from '@testing-library/react'
import { addToast } from '@/components/ui/toast'
import { SITE_NAME } from '@/features/seo/site-metadata'
import { askAgainMs, PaymentReturn, UNANSWERED_ASKS } from '../payment-return'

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

/** Lets the page ask `asks` more times: the waits after its asks `from`, `from` + 1, … */
const waitForAsks = async (asks: number, from = 1) => {
  for (let asked = from; asked < from + asks; asked++) {
    await act(() => jest.advanceTimersByTimeAsync(askAgainMs(asked)))
  }
}

const setHidden = (hidden: boolean) => {
  jest.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('PaymentReturn', () => {
  beforeEach(() => {
    mockReturnPayment.mockReset()
    mockReplace.mockReset()
    mockUseCart.mockReset().mockReturnValue({ cart: null, isLoading: false })
    jest.mocked(addToast).mockReset()
  })
  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  it('says the order is being processed in the HTML the server sends, before any script runs', () => {
    expect(renderToString(<PaymentReturn />)).toContain(
      'checkout.processingOrder'
    )
  })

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

    await waitForAsks(1)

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

    await waitForAsks(1)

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

    await waitForAsks(1)
    expect(status).toHaveAttribute('aria-busy', 'true')
  })

  it('keeps saying pending and keeps asking, ever less often, until the provider confirms', async () => {
    jest.useFakeTimers()
    mockReturnPayment.mockResolvedValue({ status: 'pending' })

    render(<PaymentReturn />)
    await waitForAsks(UNANSWERED_ASKS - 1)
    expect(screen.queryByText('checkout.paymentUnconfirmed')).toBeNull()
    await waitForAsks(30 - UNANSWERED_ASKS, UNANSWERED_ASKS)

    expect(mockReturnPayment).toHaveBeenCalledTimes(30)
    expect(askAgainMs(30)).toBe(60_000)
    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentPending'
    )

    mockReturnPayment.mockResolvedValue({ status: 'paid', orderId: 'order-4' })
    await waitForAsks(1, 30)
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringMatching(/^\/checkout\/complete\?orderId=order-4&/)
    )
  })

  it('goes back to the payment step with a message when a pending payment fails', async () => {
    jest.useFakeTimers()
    mockReturnPayment
      .mockResolvedValueOnce({ status: 'pending' })
      .mockResolvedValueOnce({ status: 'failed' })

    render(<PaymentReturn />)
    await act(() => Promise.resolve())
    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentPending'
    )
    await waitForAsks(1)

    expect(mockReplace).toHaveBeenCalledWith('/checkout/payment')
    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: 'checkout.paymentFailure',
    })
  })

  it('says the payment is unconfirmed after a while without any answer, and goes on asking', async () => {
    jest.useFakeTimers()
    mockReturnPayment.mockRejectedValue(new Error('network'))

    render(<PaymentReturn />)
    await waitForAsks(UNANSWERED_ASKS - 2)
    expect(screen.queryByText('checkout.paymentUnconfirmed')).toBeNull()
    await waitForAsks(1, UNANSWERED_ASKS - 1)
    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentUnconfirmed'
    )

    mockReturnPayment.mockResolvedValue({ status: 'pending' })
    await waitForAsks(1, UNANSWERED_ASKS)
    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentPending'
    )
  })

  it('says the payment is unconfirmed, and does not ask again, in a browser that did not start it', async () => {
    jest.useFakeTimers()
    mockReturnPayment.mockResolvedValue({ status: 'unknown' })

    render(<PaymentReturn />)
    await act(() => Promise.resolve())
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('checkout.paymentUnconfirmed')
    expect(status).toHaveAttribute('aria-busy', 'false')

    await waitForAsks(UNANSWERED_ASKS)
    await act(async () => setHidden(false))
    expect(mockReturnPayment).toHaveBeenCalledTimes(1)
    expect(mockReplace).not.toHaveBeenCalled()
    expect(addToast).not.toHaveBeenCalled()
  })

  it('does not ask while the tab is hidden, asks at once when it is shown, and never twice at a time', async () => {
    jest.useFakeTimers()
    let answer = (_: object) => {}
    mockReturnPayment
      .mockResolvedValueOnce({ status: 'pending' })
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue({ status: 'pending' })

    render(<PaymentReturn />)
    await act(() => Promise.resolve())
    setHidden(true)
    await act(() => jest.advanceTimersByTimeAsync(600_000))
    expect(mockReturnPayment).toHaveBeenCalledTimes(1)

    await act(async () => setHidden(false))
    expect(mockReturnPayment).toHaveBeenCalledTimes(2)

    // Hidden and shown again while that ask is in flight: it waits for the answer
    await act(async () => {
      setHidden(true)
      setHidden(false)
    })
    await act(() => jest.advanceTimersByTimeAsync(600_000))
    expect(mockReturnPayment).toHaveBeenCalledTimes(2)

    // Shown again before the next ask is due: one ask, not a second one from the timer
    await act(async () => answer({ status: 'pending' }))
    await act(async () => setHidden(false))
    expect(mockReturnPayment).toHaveBeenCalledTimes(3)
    await act(() => jest.advanceTimersByTimeAsync(askAgainMs(3) - 1))
    expect(mockReturnPayment).toHaveBeenCalledTimes(3)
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
    await waitForAsks(UNANSWERED_ASKS)

    expect(screen.getByRole('status')).toHaveTextContent(
      'checkout.paymentUnordered'
    )
    expect(document.title).toBe(`checkout.paymentUnordered | ${SITE_NAME}`)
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
