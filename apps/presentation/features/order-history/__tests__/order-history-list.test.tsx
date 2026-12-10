import { fireEvent, render, screen, within } from '@testing-library/react'
import type { OrderSummaryResponse } from '@core/contracts/order/order'
import { OrderHistoryList } from '../order-history-list'

jest.mock('next-intl', () => ({
  useLocale: () => 'en-US',
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      `${ns}.${key}${values ? ` ${Object.values(values).join(' ')}` : ''}`,
}))

let searchParams = new URLSearchParams()
const push = jest.fn()
const replace = jest.fn()

jest.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
  useRouter: () => ({ push, replace }),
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

let listed = [order('order-2', '1002'), order('order-1', '1001')]
// What useOrders answers besides the listed orders
let answer: Record<string, unknown> = {}
const useOrders = jest.fn()

jest.mock('../hooks/use-orders', () => ({
  useOrders: (options: unknown) => {
    useOrders(options)
    return {
      orders: listed,
      total: listed.length,
      limit: 10,
      offset: 0,
      isLoading: false,
      isPlaceholderData: false,
      error: null,
      ...answer,
    }
  },
}))

beforeEach(() => {
  searchParams = new URLSearchParams()
  listed = [order('order-2', '1002'), order('order-1', '1001')]
  answer = {}
  push.mockClear()
  replace.mockClear()
  useOrders.mockClear()
})

const filterForm = () =>
  screen.queryByRole('search', { name: 'orderHistory.filters.label' })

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

  it('lists by the filters in the URL, leaving out a status the BFF does not know', () => {
    searchParams = new URLSearchParams('orderNumber=1001&status=Bogus&page=2')

    render(<OrderHistoryList />)

    expect(useOrders).toHaveBeenCalledWith({
      page: 2,
      orderNumber: '1001',
      status: undefined,
    })
    expect(filterForm()).toBeInTheDocument()
  })

  it('shows no filters to a shopper without orders', () => {
    listed = []

    render(<OrderHistoryList />)

    expect(screen.getByText('orderHistory.emptyOrders')).toBeInTheDocument()
    expect(filterForm()).not.toBeInTheDocument()
  })

  it('says when no order matches the filters, and clears them', () => {
    searchParams = new URLSearchParams('status=Cancelled')
    listed = []

    render(<OrderHistoryList />)

    expect(
      screen.getByText('orderHistory.filters.noMatches')
    ).toBeInTheDocument()
    expect(
      screen.queryByText('orderHistory.emptyOrders')
    ).not.toBeInTheDocument()
    const clearButtons = screen.getAllByRole('button', {
      name: 'orderHistory.filters.clear',
    })
    const [inForm, inMessage] = [
      clearButtons.filter((button) => filterForm()?.contains(button)),
      clearButtons.filter((button) => !filterForm()?.contains(button)),
    ]
    expect([inForm.length, inMessage.length]).toEqual([1, 1])
    fireEvent.click(inMessage[0]!)
    expect(push).toHaveBeenCalledWith('/account/orders')
  })

  it('searches an order number from page 1', () => {
    searchParams = new URLSearchParams('page=3&status=Open')

    render(<OrderHistoryList />)
    fireEvent.change(
      screen.getByLabelText('orderHistory.filters.orderNumber'),
      { target: { value: ' 1001 ' } }
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'orderHistory.filters.search' })
    )

    expect(push).toHaveBeenCalledWith(
      '/account/orders?status=Open&orderNumber=1001'
    )
  })

  it('keeps the filters on a load error, so a failing filter can be cleared', () => {
    searchParams = new URLSearchParams('orderNumber=1001')
    answer = { error: new Error('500') }

    render(<OrderHistoryList />)

    expect(screen.getByText('orderHistory.loadError')).toBeInTheDocument()
    expect(
      within(filterForm()!).getByRole('button', {
        name: 'orderHistory.filters.clear',
      })
    ).toBeInTheDocument()
  })

  it('goes to the last page there is from a page past it, without a history entry', () => {
    searchParams = new URLSearchParams('status=Open&page=9')
    listed = []
    answer = { total: 25 }

    render(<OrderHistoryList />)

    expect(replace).toHaveBeenCalledWith('/account/orders?status=Open&page=3')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('waits for the answer while the empty list of the last filter is still shown', () => {
    listed = []
    answer = { isPlaceholderData: true }

    render(<OrderHistoryList />)

    expect(
      screen.queryByText('orderHistory.emptyOrders')
    ).not.toBeInTheDocument()
    expect(filterForm()).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })
})
