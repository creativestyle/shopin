import { render, screen } from '@testing-library/react'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderDetailStatusCard } from '../components/order-detail-status-card'

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
}))

const price = { regularPriceInCents: 2000, currency: 'EUR' }

function order(paymentInfo: OrderResponse['paymentInfo']): OrderResponse {
  return {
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
}

const payment = {
  method: 'invoice',
  provider: 'psp',
  status: 'pending' as const,
  amount: price,
}

describe('OrderDetailStatusCard payment method', () => {
  it('shows the payment name in the request language', () => {
    render(
      <OrderDetailStatusCard
        order={order({ ...payment, name: 'Invoice' })}
        locale='en-US'
      />
    )

    expect(screen.getByText('Invoice')).toBeInTheDocument()
  })

  it('shows the method when the payment has no name', () => {
    render(
      <OrderDetailStatusCard
        order={order(payment)}
        locale='en-US'
      />
    )

    expect(screen.getByText('invoice')).toBeInTheDocument()
  })

  it('shows no payment method without a payment', () => {
    render(
      <OrderDetailStatusCard
        order={order(undefined)}
        locale='en-US'
      />
    )

    expect(
      screen.queryByText('orderHistory.paymentMethod')
    ).not.toBeInTheDocument()
  })
})

describe('OrderDetailStatusCard order date', () => {
  it('shows the order date in the active locale', () => {
    render(
      <OrderDetailStatusCard
        // Midday, so no time zone moves the date to another day
        order={{ ...order(undefined), createdAt: '2026-01-15T12:00:00.000Z' }}
        locale='de'
      />
    )

    expect(screen.getByText('15.01.2026')).toBeInTheDocument()
  })
})
