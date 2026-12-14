import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
  isReorderPending = false
  isAnyReorderPending = false
})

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
