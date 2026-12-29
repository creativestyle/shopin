import { render, screen } from '@testing-library/react'
import type { PaymentMethodResponse } from '@core/contracts/cart/payment-method'
import { PaymentPreview } from '../components/payment/payment-preview'

let mockMethods: PaymentMethodResponse[]

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
  useLocale: () => 'en',
}))

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({
    cart: {
      id: 'cart-1',
      paymentInfo: { method: 'invoice', provider: 'psp', name: 'Invoice' },
    },
  }),
}))

jest.mock('../hooks/use-payment-methods', () => ({
  usePaymentMethods: () => ({ data: { paymentMethods: mockMethods } }),
}))

describe('PaymentPreview', () => {
  it('shows the offered method in the shopper’s language', () => {
    mockMethods = [
      {
        id: 'invoice',
        name: 'Invoice',
        method: 'invoice',
        provider: 'psp',
        localizedDescription: { en: 'Invoice (14 days)' },
      },
    ]

    render(<PaymentPreview />)

    expect(screen.getByText('Invoice (14 days)')).toBeInTheDocument()
  })

  it('still shows the cart’s method once it is no longer offered for the cart', () => {
    mockMethods = [
      {
        id: 'prepayment',
        name: 'Prepayment',
        method: 'bank-transfer',
        provider: 'psp',
      },
    ]

    render(<PaymentPreview />)

    expect(screen.getByText('Invoice')).toBeInTheDocument()
  })
})
