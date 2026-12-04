import { render, screen } from '@testing-library/react'
import { PaymentSuccessCallback } from '../payment-success-callback'

const RAW_ERROR =
  '500 Internal Server Error (BFF POST /order, correlationId: abc)'

jest.mock('@/lib/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}))

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: { id: 'cart-1' } }),
}))

let mockError: Error = new Error(RAW_ERROR)

jest.mock('../hooks/use-create-checkout-order', () => ({
  ...jest.requireActual('../hooks/use-create-checkout-order'),
  useCreateCheckoutOrder: () => ({
    createOrder: jest.fn(),
    error: mockError,
    isPending: false,
  }),
}))

describe('PaymentSuccessCallback', () => {
  beforeEach(() => {
    mockError = new Error(RAW_ERROR)
  })

  it('shows only translated text when order creation fails', () => {
    const { container } = render(<PaymentSuccessCallback />)

    expect(screen.getByText('checkout.orderCreationError')).toBeInTheDocument()
    expect(container).not.toHaveTextContent('BFF POST')
    expect(container).not.toHaveTextContent('500')
    expect(container).not.toHaveTextContent('abc')
  })

  it('keeps the processing state while an unpaid cart is redirected', () => {
    mockError = new Error('402 Payment Required (BFF POST /order)')

    render(<PaymentSuccessCallback />)

    expect(screen.getByText('checkout.processingOrder')).toBeInTheDocument()
    expect(screen.queryByText('checkout.retry')).not.toBeInTheDocument()
  })
})
