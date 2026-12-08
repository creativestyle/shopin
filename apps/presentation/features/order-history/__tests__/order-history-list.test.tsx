import { render, screen, within } from '@testing-library/react'
import type { OrderSummaryResponse } from '@core/contracts/order/order'
import { OrderHistoryList } from '../order-history-list'

jest.mock('next-intl', () => ({
  useLocale: () => 'en-US',
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      `${ns}.${key}${values ? ` ${Object.values(values).join(' ')}` : ''}`,
}))

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/account/orders',
}))

jest.mock('@/lib/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

const price = { regularPriceInCents: 2000, currency: 'EUR' }

function order(id: string, orderNumber: string): OrderSummaryResponse {
  return {
    id,
    orderNumber,
    createdAt: '2026-01-01T00:00:00.000Z',
    orderState: 'Open',
    grandTotal: price,
    currency: 'EUR',
    itemCount: 1,
    lineItemImages: [],
  }
}

jest.mock('../hooks/use-orders', () => ({
  useOrders: () => ({
    orders: [order('order-2', '1002'), order('order-1', '1001')],
    total: 2,
    limit: 10,
    offset: 0,
    isLoading: false,
    error: null,
  }),
}))

describe('OrderHistoryList', () => {
  it('lists the orders in a named list, each named by its number', () => {
    render(<OrderHistoryList />)

    const list = screen.getByRole('list', {
      name: 'account.myAccount.ordersLabel',
    })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label'))
    ).toEqual([
      'orderHistory.orderNumber 1002',
      'orderHistory.orderNumber 1001',
    ])
  })

  it("links each order's entry to its detail page", () => {
    render(<OrderHistoryList />)

    const entry = screen.getByRole('listitem', {
      name: 'orderHistory.orderNumber 1001',
    })
    expect(
      within(entry).getByRole('link', { name: 'orderHistory.viewOrder' })
    ).toHaveAttribute('href', '/account/orders/order-1?from=orders')
  })
})
