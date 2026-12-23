import { render, screen } from '@testing-library/react'
import type { OrderResponse } from '@core/contracts/order/order'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'
import { CheckoutComplete } from '../checkout-complete'

let mockOrder: OrderResponse
jest.mock('../hooks/use-checkout-complete-order', () => ({
  useCheckoutCompleteOrder: () => ({
    order: mockOrder,
    isLoading: false,
    error: null,
    isValid: true,
  }),
}))
jest.mock('@/features/cart/cart-preview', () => ({ CartPreview: () => null }))
jest.mock('@/features/address/use-format-address-lines', () => ({
  useFormatAddressLines: () => [],
}))

const price = { regularPriceInCents: 2000, currency: 'EUR' }
const priced = { price, total: price }
const payment = {
  method: 'invoice',
  provider: 'psp',
  status: 'pending' as const,
  amount: price,
}

function renderWith(paymentInfo: OrderResponse['paymentInfo']) {
  mockOrder = {
    id: 'order-1',
    orderNumber: '1001',
    createdAt: '2026-01-01T00:00:00.000Z',
    orderState: 'Open',
    lineItems: [],
    subtotal: price,
    grandTotal: price,
    currency: 'EUR',
    itemCount: 0,
    paymentInfo,
    deliveries: [],
    returnItems: [],
  }
  render(<CheckoutComplete />)
}

/** The text under the order details' "Payment" label (translation keys: next-intl is mocked). */
const paymentText = () =>
  screen.getByText('checkout.complete.payment').nextElementSibling?.textContent

describe('CheckoutComplete payment', () => {
  it("shows the payment method's name", () => {
    renderWith({ ...payment, name: 'Rechnung' })

    expect(paymentText()).toBe('Rechnung')
  })

  it('falls back to the translated label without a name', () => {
    renderWith(payment)

    expect(paymentText()).toBe('checkout.complete.paymentMethod')
  })

  it.each([
    ['en-US', enUS, 'unknown'],
    ['de-DE', deDE, 'unbekannt'],
  ])('has the fallback label in %s', (_, messages, fallback) => {
    expect(messages.checkout.complete.paymentMethod).toBe(fallback)
  })
})

describe('CheckoutComplete shipped to several addresses', () => {
  it('lists each address instead of one delivery address', () => {
    mockOrder = {
      id: 'order-1',
      orderNumber: '1001',
      createdAt: '2026-01-01T00:00:00.000Z',
      orderState: 'Open',
      lineItems: [
        {
          id: 'line-1',
          productId: 'p-1',
          quantity: 3,
          name: 'Shirt',
          ...priced,
        },
      ],
      subtotal: price,
      grandTotal: price,
      currency: 'EUR',
      itemCount: 3,
      paymentInfo: payment,
      deliveries: [],
      returnItems: [],
      shippingSplit: [
        {
          key: 'home',
          address: { city: 'Berlin' },
          lines: [{ lineItemId: 'line-1', quantity: 2 }],
          shippingInfo: {
            shippingMethodId: 'express',
            shippingMethodName: 'Express',
            price,
          },
        },
        {
          key: 'gift',
          address: { city: 'Hamburg' },
          lines: [{ lineItemId: 'line-1', quantity: 1 }],
          shippingInfo: {
            shippingMethodId: 'standard',
            shippingMethodName: 'Standard',
            price,
          },
        },
      ],
    }

    render(<CheckoutComplete />)

    // One section per address; what each holds: the ShippingSplitList tests
    expect(
      screen.getAllByRole('region', { name: 'shippingSplit.heading' })
    ).toHaveLength(2)
    expect(
      screen.queryByText('checkout.complete.deliveryMethod')
    ).not.toBeInTheDocument()
  })
})
