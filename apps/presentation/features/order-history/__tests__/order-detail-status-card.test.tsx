import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type {
  DeliveryResponse,
  OrderResponse,
} from '@core/contracts/order/order'
import { OrderDetailStatusCard } from '../components/order-detail-status-card'

jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      `${ns ? `${ns}.` : ''}${key}${values ? ` ${Object.values(values).join(' ')}` : ''}`,
}))

const price = { regularPriceInCents: 2000, currency: 'EUR' }
const address = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street',
  streetNumber: '1',
  postalCode: '10001',
  city: 'New York',
  country: 'US',
}

function order(overrides: Partial<OrderResponse> = {}): OrderResponse {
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
    deliveries: [],
    returnItems: [],
    ...overrides,
  }
}

const payment = {
  method: 'invoice',
  provider: 'psp',
  status: 'paid' as const,
  amount: price,
}

function delivery(id: string, trackingUrls: string[]): DeliveryResponse {
  return {
    id,
    createdAt: '2026-01-02T12:00:00.000Z',
    items: [],
    parcels: trackingUrls.map((trackingUrl, index) => ({
      id: `${id}-parcel-${index}`,
      trackingUrl,
    })),
  }
}

describe('OrderDetailStatusCard payment status', () => {
  it('shows the payment status with the payment name in the request language', () => {
    render(
      <OrderDetailStatusCard
        order={order({ paymentInfo: { ...payment, name: 'Invoice' } })}
        locale='en-US'
      />
    )

    expect(
      screen.getByText(
        'orderHistory.paymentStatusValue orderHistory.paymentStates.paid Invoice'
      )
    ).toBeInTheDocument()
  })

  it('shows the method when the payment has no name', () => {
    render(
      <OrderDetailStatusCard
        order={order({ paymentInfo: payment })}
        locale='en-US'
      />
    )

    expect(
      screen.getByText(
        'orderHistory.paymentStatusValue orderHistory.paymentStates.paid invoice'
      )
    ).toBeInTheDocument()
  })

  it('shows no payment status without a payment', () => {
    render(
      <OrderDetailStatusCard
        order={order()}
        locale='en-US'
      />
    )

    expect(
      screen.queryByText('orderHistory.paymentStatus')
    ).not.toBeInTheDocument()
  })
})

describe('OrderDetailStatusCard order date', () => {
  it('shows the order date and time in the active locale', () => {
    render(
      <OrderDetailStatusCard
        // Midday, so no time zone moves the date to another day
        order={order({ createdAt: '2026-01-15T12:00:00.000Z' })}
        locale='de'
      />
    )

    expect(screen.getByText(/^15\.01\.2026, \d{2}:\d{2}$/)).toBeInTheDocument()
  })
})

describe('OrderDetailStatusCard track shipment', () => {
  it('opens the only tracking link in a new tab', () => {
    render(
      <OrderDetailStatusCard
        order={order({
          deliveries: [delivery('delivery-1', ['https://carrier.example/1'])],
        })}
        locale='en-US'
      />
    )

    const link = screen.getByRole('link', {
      name: 'orderHistory.trackShipmentNewTab',
    })
    expect(link).toHaveAttribute('href', 'https://carrier.example/1')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('leads to the deliveries when several parcels are tracked', () => {
    render(
      <OrderDetailStatusCard
        order={order({
          deliveries: [
            delivery('delivery-1', ['https://carrier.example/1']),
            delivery('delivery-2', ['https://carrier.example/2']),
          ],
        })}
        locale='en-US'
      />
    )

    expect(
      screen.getByRole('link', { name: 'orderHistory.trackShipment' })
    ).toHaveAttribute('href', '#order-deliveries')
  })

  it('shows no tracking without a tracking link', () => {
    render(
      <OrderDetailStatusCard
        order={order({ deliveries: [delivery('delivery-1', [])] })}
        locale='en-US'
      />
    )

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('OrderDetailStatusCard more details', () => {
  it('shows the addresses once the details are expanded', async () => {
    const user = userEvent.setup()
    render(
      <OrderDetailStatusCard
        order={order({ shippingAddress: address, billingAddress: address })}
        locale='en-US'
      />
    )

    const toggle = screen.getByRole('button', {
      name: 'orderHistory.moreDetails',
    })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(
      screen.queryByRole('region', { name: 'orderHistory.shippingAddress' })
    ).not.toBeInTheDocument()

    await user.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(
      within(
        screen.getByRole('region', { name: 'orderHistory.shippingAddress' })
      ).getByText('Ada Lovelace')
    ).toBeVisible()
  })

  it('offers no details without an address', () => {
    render(
      <OrderDetailStatusCard
        order={order()}
        locale='en-US'
      />
    )

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
