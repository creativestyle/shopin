import { render, screen } from '@testing-library/react'
import type { PaymentMethodResponse } from '@core/contracts/cart/payment-method'
import { PaymentActive } from '../checkout-payment-active'

type PaymentMethodsState = {
  data?: { paymentMethods: PaymentMethodResponse[] }
  isLoading: boolean
  error: Error | null
}

let mockPaymentMethodsState: PaymentMethodsState

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
  useLocale: () => 'en',
}))

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: { id: 'cart-1', paymentInfo: {} } }),
}))

jest.mock('../hooks/use-payment-methods', () => ({
  usePaymentMethods: () => mockPaymentMethodsState,
}))

jest.mock('../hooks/use-set-payment-method', () => ({
  useSetPaymentMethod: () => ({
    handleSetPaymentMethod: jest.fn(),
    isPending: false,
  }),
}))

jest.mock('../components/checkout-steps-frame/use-checkout-navigation', () => ({
  useCheckoutNavigation: () => ({ handleNextStep: jest.fn() }),
}))

jest.mock(
  '../components/checkout-steps-frame/use-checkout-button-label',
  () => ({ useCheckoutButtonLabel: () => 'Continue' })
)

const method = (
  overrides: Partial<PaymentMethodResponse> = {}
): PaymentMethodResponse => ({
  id: 'invoice',
  name: 'Invoice',
  method: 'invoice',
  provider: 'psp',
  ...overrides,
})

const loaded = (paymentMethods: PaymentMethodResponse[]) => {
  mockPaymentMethodsState = {
    data: { paymentMethods },
    isLoading: false,
    error: null,
  }
}

describe('PaymentActive', () => {
  it('shows a spinner while the methods load', () => {
    mockPaymentMethodsState = { isLoading: true, error: null }

    render(<PaymentActive />)

    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(
      screen.queryByText('checkout.payment.noMethodsAvailable')
    ).not.toBeInTheDocument()
  })

  it('shows a load error, not the empty message, when loading fails', () => {
    mockPaymentMethodsState = { isLoading: false, error: new Error('boom') }

    render(<PaymentActive />)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'checkout.payment.loadError'
    )
    expect(
      screen.queryByText('checkout.payment.noMethodsAvailable')
    ).not.toBeInTheDocument()
  })

  it('says so when no method is offered for the cart', () => {
    loaded([])

    render(<PaymentActive />)

    expect(
      screen.getByText('checkout.payment.noMethodsAvailable')
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('lists exactly the methods offered, in their order, each named, with its logo beside the name', () => {
    loaded([
      method({
        id: 'prepayment',
        name: 'Prepayment',
        method: 'bank-transfer',
        logo: 'data:image/svg+xml,bank',
      }),
      method({ localizedDescription: { en: 'Invoice (14 days)' } }),
    ])

    const { container } = render(<PaymentActive />)

    expect(
      screen.getAllByRole('radio').map((radio) => radio.getAttribute('value'))
    ).toEqual(['prepayment', 'invoice'])
    expect(
      screen.getByRole('radio', { name: 'Prepayment' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('radio', { name: 'Invoice (14 days)' })
    ).toBeInTheDocument()
    // Decorative: the name already says what it is
    const logos = container.querySelectorAll('img')
    expect(logos).toHaveLength(1)
    expect(logos[0]).toHaveAttribute('src', 'data:image/svg+xml,bank')
    expect(logos[0]).toHaveAttribute('alt', '')
  })

  it('keeps the loaded methods when a refetch fails', () => {
    mockPaymentMethodsState = {
      data: { paymentMethods: [method()] },
      isLoading: false,
      error: new Error('boom'),
    }

    render(<PaymentActive />)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Invoice' })).toBeInTheDocument()
  })
})
