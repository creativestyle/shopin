import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReviewActive } from '../checkout-review-active'

const mockHandleInitiatePayment = jest.fn()
let mockIsPending = false

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/checkout/review',
  useSearchParams: () => new URLSearchParams(),
}))

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: { id: 'cart-1' } }),
}))

jest.mock('../hooks/use-initiate-payment', () => ({
  useInitiatePayment: () => ({
    handleInitiatePayment: mockHandleInitiatePayment,
    isPending: mockIsPending,
  }),
}))

jest.mock('@/components/ui/toast', () => ({
  addToast: jest.fn(),
}))

const TERMS_ERROR = 'checkout.steps.review.termsRequired'
const BUY_NOW = 'checkout.steps.review.buyNow'

describe('ReviewActive', () => {
  beforeEach(() => {
    mockHandleInitiatePayment.mockReset()
    mockHandleInitiatePayment.mockResolvedValue(null)
    mockIsPending = false
  })

  it('keeps Buy now focusable while the payment starts, and starts nothing more', async () => {
    mockIsPending = true
    const user = userEvent.setup()
    render(<ReviewActive />)
    await user.click(screen.getByRole('checkbox'))
    const button = screen.getByRole('button', {
      name: 'checkout.steps.review.processing',
    })

    await user.click(button)

    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).not.toBeDisabled()
    expect(mockHandleInitiatePayment).not.toHaveBeenCalled()
  })

  it('renders no error state initially', () => {
    render(<ReviewActive />)

    const checkbox = screen.getByRole('checkbox')
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(checkbox).not.toHaveAttribute('aria-invalid')
    expect(checkbox).not.toHaveAttribute('aria-describedby')
  })

  it('shows a single linked alert when placing order without accepting terms', async () => {
    const user = userEvent.setup()
    render(<ReviewActive />)

    await user.click(screen.getByRole('button', { name: BUY_NOW }))

    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toHaveTextContent(TERMS_ERROR)

    const checkbox = screen.getByRole('checkbox')
    expect(checkbox).toHaveAttribute('aria-invalid', 'true')
    expect(checkbox).toHaveAttribute(
      'aria-describedby',
      screen.getByText(TERMS_ERROR).id
    )
    expect(mockHandleInitiatePayment).not.toHaveBeenCalled()
  })

  it('clears the error when terms are accepted', async () => {
    const user = userEvent.setup()
    render(<ReviewActive />)

    await user.click(screen.getByRole('button', { name: BUY_NOW }))
    await user.click(screen.getByRole('checkbox'))

    const checkbox = screen.getByRole('checkbox')
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(checkbox).not.toHaveAttribute('aria-invalid')
    expect(checkbox).not.toHaveAttribute('aria-describedby')
  })

  it('initiates payment, for the cart the BFF finds in the session, when terms are accepted', async () => {
    const user = userEvent.setup()
    render(<ReviewActive />)

    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: BUY_NOW }))

    expect(mockHandleInitiatePayment).toHaveBeenCalledTimes(1)
    expect(mockHandleInitiatePayment).toHaveBeenCalledWith()
  })
})
