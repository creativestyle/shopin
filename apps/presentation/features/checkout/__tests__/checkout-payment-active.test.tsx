import type { ReactNode } from 'react'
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
let mockQuery = ''
const mockSetPaymentMethod = jest.fn()
const mockNextStep = jest.fn()

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockQuery),
}))

jest.mock('@/lib/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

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
  useCheckoutNavigation: () => ({ handleNextStep: mockNextStep }),
}))

jest.mock(
  '../components/checkout-steps-frame/use-checkout-button-label',
  () => ({ useCheckoutButtonLabel: () => 'Continue' })
)

const NO_METHODS = 'checkout.payment.noMethodsAvailable'
const NOT_OFFERED = 'checkout.paymentMethodNotOffered'
const FAILURE = 'checkout.paymentFailure'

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

/** The status regions that are not the spinner's: the failed payment's and the step's own, mounted in every state. */
const statuses = () =>
  screen.getAllByRole('status').filter((status) => status.tagName === 'P')
const failureStatus = () => statuses()[0]
const stepStatus = () => statuses()[1]

const nextFrame = () =>
  act(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  )

describe('PaymentActive', () => {
  beforeEach(() => {
    mockCart = { id: 'cart-1' }
    mockIsSaving = false
    mockQuery = ''
    mockSetPaymentMethod.mockReset()
    mockNextStep.mockReset()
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

  describe('after a failed payment', () => {
    const cartLink = () =>
      screen.queryByRole('link', { name: 'checkout.backToCart' })

    beforeEach(() => {
      mockQuery = 'payment=failed'
      window.history.replaceState(null, '', '/checkout/payment?payment=failed')
      loaded([prepayment])
    })

    it('says so a frame after it mounts, with a link to the cart, apart from the notice about the method', async () => {
      const amount = { regularPriceInCents: 1990, currency: 'EUR' }
      const chosen = { method: 'invoice', provider: 'psp', amount }
      mockCart.paymentInfo = { ...chosen, status: 'pending' }
      render(<PaymentActive />)
      const status = failureStatus()
      expect(status).toBeEmptyDOMElement()
      await nextFrame()

      expect(status.textContent).toBe(FAILURE)
      expect(stepStatus().textContent).toBe(NOT_OFFERED)
      expect(cartLink()).toHaveAttribute('href', '/cart')
    })

    it.each([
      ['', false],
      ['payment=paid', false],
      ['payment=x&payment=failed', false],
      ['payment=failed&payment=x', true],
    ])('with the query "%s", shows the message: %s', async (query, shown) => {
      mockQuery = query

      render(<PaymentActive />)
      await nextFrame()

      expect(failureStatus().textContent).toBe(shown ? FAILURE : '')
      expect(!!cartLink()).toBe(shown)
    })

    it.each([
      ['clears it from the address once the method is saved', {}, '', 1],
      ['keeps it when saving fails', null, '?payment=failed', 0],
    ])('on Continue, %s', async (_, saved, search, steps) => {
      mockSetPaymentMethod.mockResolvedValue(saved)
      render(<PaymentActive />)

      await userEvent.click(screen.getByRole('button', { name: 'Continue' }))

      expect(mockSetPaymentMethod).toHaveBeenCalledTimes(1)
      expect(window.location.pathname).toBe('/checkout/payment')
      expect(window.location.search).toBe(search)
      expect(mockNextStep).toHaveBeenCalledTimes(steps)
    })
  })
})
