import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

const policy = {
  windowDays: 14,
  cost: { regularPriceInCents: 0, currency: 'EUR' },
}
let returns: typeof policy | null = policy
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { returns } }),
}))

// Radix Checkbox measures itself
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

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

const handleReorder = jest.fn()
let isReorderPending = false
let isAnyReorderPending = false
jest.mock('../hooks/use-reorder', () => ({
  useReorder: () => ({
    handleReorder,
    isPending: isReorderPending,
    isAnyPending: isAnyReorderPending,
  }),
}))

const setTrigger = jest.fn()
jest.mock('@/features/cart/cart-add-to-cart-modal-provider', () => ({
  useAddToCartModal: () => ({ setTrigger }),
}))

beforeEach(() => {
  jest.clearAllMocks()
  searchParams = new URLSearchParams()
  listed = [order('order-2', '1002'), order('order-1', '1001')]
  answer = {}
  returns = policy
  isReorderPending = false
  isAnyReorderPending = false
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
      withReturns: false,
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

  it('lists only orders with a return when the returns filter is checked', () => {
    searchParams = new URLSearchParams('withReturns=true&page=2')

    render(<OrderHistoryList />)

    expect(useOrders).toHaveBeenCalledWith(
      expect.objectContaining({ withReturns: true })
    )
    const checkbox = screen.getByRole('checkbox', {
      name: 'orderHistory.filters.withReturns',
    })
    expect(checkbox).toBeChecked()
    fireEvent.click(checkbox)
    expect(push).toHaveBeenCalledWith('/account/orders')
  })

  it('checks the returns filter from page 1', () => {
    searchParams = new URLSearchParams('page=2')

    render(<OrderHistoryList />)
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'orderHistory.filters.withReturns' })
    )

    expect(push).toHaveBeenCalledWith('/account/orders?withReturns=true')
  })

  it('offers no returns filter while returns are off', () => {
    returns = null

    render(<OrderHistoryList />)

    expect(filterForm()).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it.each([
    ['says there are no returns yet', 'withReturns=true', 'noReturns'],
    [
      'says no order matches with another filter too',
      'withReturns=true&status=Open',
      'noMatches',
    ],
  ])('%s when nothing is listed', (_, query, message) => {
    searchParams = new URLSearchParams(query)
    listed = []

    render(<OrderHistoryList />)

    expect(screen.getByRole('status')).toHaveTextContent(
      `orderHistory.filters.${message}`
    )
  })

  it('announces the result of a filter in a status region that stays mounted while it loads', () => {
    const { rerender } = render(<OrderHistoryList />)
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent('orderHistory.showingResults 1 2 2')

    searchParams = new URLSearchParams('status=Cancelled')
    listed = []
    answer = { isPlaceholderData: true }
    rerender(<OrderHistoryList />)
    expect(region).toBeInTheDocument()
    expect(region).toBeEmptyDOMElement()

    answer = {}
    rerender(<OrderHistoryList />)
    expect(region).toBeInTheDocument()
    expect(region).toHaveTextContent('orderHistory.filters.noMatches')
  })

  it.each(['in the filter bar', 'in the message'])(
    'moves focus to the order-number field when Clear %s removes the button',
    async (place) => {
      const user = userEvent.setup()
      searchParams = new URLSearchParams('status=Cancelled')
      listed = []
      render(<OrderHistoryList />)

      const clear = screen
        .getAllByRole('button', { name: 'orderHistory.filters.clear' })
        .find(
          (button) =>
            Boolean(filterForm()?.contains(button)) ===
            (place === 'in the filter bar')
        )!
      await user.click(clear)

      expect(push).toHaveBeenCalledWith('/account/orders')
      expect(
        screen.getByLabelText('orderHistory.filters.orderNumber')
      ).toHaveFocus()
    }
  )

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

  it('keeps the order-number field and its focus when the list fails to load after a clear', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('status=Open')
    const { rerender } = render(<OrderHistoryList />)
    const field = screen.getByLabelText('orderHistory.filters.orderNumber')
    await user.click(
      within(filterForm()!).getByRole('button', {
        name: 'orderHistory.filters.clear',
      })
    )

    searchParams = new URLSearchParams()
    listed = []
    answer = { error: new Error('500') }
    rerender(<OrderHistoryList />)

    expect(screen.getByText('orderHistory.loadError')).toBeInTheDocument()
    expect(field).toBeInTheDocument()
    expect(field).toHaveFocus()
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

  it("puts each order's lines back into the cart from its entry", async () => {
    const user = userEvent.setup()
    render(<OrderHistoryList />)

    const entry = screen.getByRole('listitem', {
      name: 'orderHistory.orderNumber 1001',
    })
    const button = within(entry).getByRole('button', {
      name: 'orderHistory.orderAgain.button orderHistory.orderNumber 1001',
    })
    await user.click(button)

    expect(handleReorder).toHaveBeenCalledWith('order-1')
    // The cart sheet returns focus here when it closes
    expect(setTrigger).toHaveBeenCalledWith(button)
  })

  it('names each order-again button by its order', () => {
    render(<OrderHistoryList />)

    expect(
      screen
        .getAllByRole('button', { name: /^orderHistory\.orderAgain\.button/ })
        .map((button) => button.textContent)
    ).toEqual([
      'orderHistory.orderAgain.button orderHistory.orderNumber 1002',
      'orderHistory.orderAgain.button orderHistory.orderNumber 1001',
    ])
  })

  it('marks the clicked order-again button busy while its order is added', () => {
    isReorderPending = true
    isAnyReorderPending = true
    render(<OrderHistoryList />)

    const entry = screen.getByRole('listitem', {
      name: 'orderHistory.orderNumber 1001',
    })
    const button = within(entry).getByRole('button', {
      name: 'orderHistory.orderAgain.adding orderHistory.orderNumber 1001',
    })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).toBeEnabled()
  })

  it("disables every order's button while any reorder runs, keeping them focusable", async () => {
    isAnyReorderPending = true
    const user = userEvent.setup()
    render(<OrderHistoryList />)

    const buttons = screen.getAllByRole('button', {
      name: /^orderHistory\.orderAgain\.button/,
    })
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
    }

    // A keyboard press is not stopped by pointer-events
    buttons[1].focus()
    await user.keyboard('{Enter}')
    expect(buttons[1]).toHaveFocus()
    expect(handleReorder).not.toHaveBeenCalled()
  })
})
