import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { PaymentMethodResponse } from '@core/contracts/cart/payment-method'
import { PaymentActive } from '../checkout-payment-active'

type PaymentMethodsState = {
  data?: { paymentMethods: PaymentMethodResponse[] }
  isLoading: boolean
  error: Error | null
  isPlaceholderData?: boolean
}

let mockPaymentMethodsState: PaymentMethodsState
let mockCart: Partial<CartResponse>
let mockIsSaving = false
const mockSetPaymentMethod = jest.fn()

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
  useLocale: () => 'en',
}))

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: mockCart }),
}))

jest.mock('../hooks/use-payment-methods', () => ({
  usePaymentMethods: () => mockPaymentMethodsState,
}))

jest.mock('../hooks/use-set-payment-method', () => ({
  useSetPaymentMethod: () => ({
    handleSetPaymentMethod: mockSetPaymentMethod,
    isPending: mockIsSaving,
  }),
}))

jest.mock('../components/checkout-steps-frame/use-checkout-navigation', () => ({
  useCheckoutNavigation: () => ({ handleNextStep: jest.fn() }),
}))

jest.mock(
  '../components/checkout-steps-frame/use-checkout-button-label',
  () => ({ useCheckoutButtonLabel: () => 'Continue' })
)

const NO_METHODS = 'checkout.payment.noMethodsAvailable'
const NOT_OFFERED = 'checkout.paymentMethodNotOffered'

const method = (
  overrides: Partial<PaymentMethodResponse> = {}
): PaymentMethodResponse => ({
  id: 'invoice',
  name: 'Invoice',
  method: 'invoice',
  provider: 'psp',
  ...overrides,
})

const prepayment = method({
  id: 'prepayment',
  name: 'Prepayment',
  method: 'bank-transfer',
})

const loaded = (
  paymentMethods: PaymentMethodResponse[],
  state: Partial<PaymentMethodsState> = {}
) => {
  mockPaymentMethodsState = {
    data: { paymentMethods },
    isLoading: false,
    error: null,
    ...state,
  }
}

/** The status region that is not the spinner's: the step's own, mounted in every state. */
const stepStatus = () =>
  screen
    .getAllByRole('status')
    .find((status) => status.tagName === 'P') as HTMLElement

const nextFrame = () =>
  act(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  )

describe('PaymentActive', () => {
  beforeEach(() => {
    mockCart = { id: 'cart-1' }
    mockIsSaving = false
    mockSetPaymentMethod.mockReset()
  })

  it('shows a spinner while the methods load, beside an empty status region and alert', () => {
    mockPaymentMethodsState = { isLoading: true, error: null }

    render(<PaymentActive />)

    expect(screen.getByText('common.loadingAriaLabel')).toBeInTheDocument()
    expect(stepStatus()).toBeEmptyDOMElement()
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('fills the alert mounted while loading when loading fails, not the empty message', () => {
    mockPaymentMethodsState = { isLoading: true, error: null }
    const { rerender } = render(<PaymentActive />)
    const alert = screen.getByRole('alert')

    mockPaymentMethodsState = { isLoading: false, error: new Error('boom') }
    rerender(<PaymentActive />)

    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).toHaveTextContent('checkout.payment.loadError')
    expect(screen.queryByText(NO_METHODS)).not.toBeInTheDocument()
  })

  it('announces that no method is offered in the status region mounted while loading', async () => {
    mockPaymentMethodsState = { isLoading: true, error: null }
    const { rerender } = render(<PaymentActive />)
    const status = stepStatus()

    loaded([])
    rerender(<PaymentActive />)
    await nextFrame()

    expect(stepStatus()).toBe(status)
    expect(status).toHaveTextContent(NO_METHODS)
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('lists exactly the methods offered, in their order, in a named group, each with its logo beside the name', () => {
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
      screen.getByRole('radiogroup', { name: 'checkout.payment.title' })
    ).toBeInTheDocument()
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
    loaded([method()], { error: new Error('boom') })

    render(<PaymentActive />)

    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(screen.getByRole('radio', { name: 'Invoice' })).toBeInTheDocument()
  })

  it('says, a frame after it mounts, that the cart’s method is no longer offered, and preselects one that is', async () => {
    mockCart = {
      id: 'cart-1',
      paymentInfo: {
        method: 'invoice',
        provider: 'psp',
        name: 'Invoice',
        status: 'pending',
        amount: { regularPriceInCents: 1990, currency: 'EUR' },
      },
    }
    loaded([prepayment])

    render(<PaymentActive />)
    const status = stepStatus()
    expect(status).toBeEmptyDOMElement()
    await nextFrame()

    expect(status).toHaveTextContent(NOT_OFFERED)
    expect(screen.getByRole('radio', { name: 'Prepayment' })).toBeChecked()
  })

  it('says nothing while the cart’s method is offered', async () => {
    mockCart = {
      id: 'cart-1',
      paymentInfo: {
        method: 'invoice',
        provider: 'psp',
        status: 'pending',
        amount: { regularPriceInCents: 1990, currency: 'EUR' },
      },
    }
    loaded([prepayment, method()])

    render(<PaymentActive />)
    await nextFrame()

    expect(stepStatus()).toBeEmptyDOMElement()
    expect(screen.getByRole('radio', { name: 'Invoice' })).toBeChecked()
  })

  it.each([
    [
      'while the list on screen is the last cart’s, asked again',
      () => loaded([method()], { isPlaceholderData: true }),
    ],
    [
      'while the method is being saved',
      () => {
        loaded([method()])
        mockIsSaving = true
      },
    ],
  ])('keeps Continue focusable but saves nothing %s', async (_, arrange) => {
    arrange()
    const user = userEvent.setup()
    render(<PaymentActive />)
    const button = screen.getByRole('button', { name: 'Continue' })

    await user.click(button)

    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    expect(mockSetPaymentMethod).not.toHaveBeenCalled()
  })

  it('does not say the cart’s method is gone while the list on screen is the last cart’s', async () => {
    mockCart = {
      id: 'cart-1',
      paymentInfo: {
        method: 'invoice',
        provider: 'psp',
        status: 'pending',
        amount: { regularPriceInCents: 1990, currency: 'EUR' },
      },
    }
    loaded([prepayment], { isPlaceholderData: true })

    render(<PaymentActive />)
    await nextFrame()

    expect(stepStatus()).toBeEmptyDOMElement()
  })
})
