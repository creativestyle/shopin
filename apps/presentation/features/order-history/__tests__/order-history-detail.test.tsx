import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderHistoryDetail } from '../order-history-detail'

jest.mock('next-intl', () => ({
  useLocale: () => 'en-US',
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      `${ns}.${key}${values ? ` ${Object.values(values).join(' ')}` : ''}`,
}))

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ back: jest.fn() }),
}))

jest.mock('@/lib/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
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

const order: OrderResponse = {
  id: 'order-1',
  orderNumber: '1001',
  createdAt: '2026-01-01T00:00:00.000Z',
  orderState: 'Open',
  lineItems: [
    {
      id: 'line-1',
      productId: 'product-1',
      name: 'Blue Shirt',
      quantity: 1,
      price,
    },
    {
      id: 'line-2',
      productId: 'product-2',
      name: 'Red Shoes',
      quantity: 2,
      price,
    },
  ],
  subtotal: price,
  grandTotal: price,
  currency: 'EUR',
  itemCount: 3,
  shippingAddress: address,
  billingAddress: { ...address, firstName: 'Grace' },
}

jest.mock('../hooks/use-order-detail', () => ({
  useOrderDetail: () => ({ order, isLoading: false, error: null }),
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

describe('OrderHistoryDetail', () => {
  it('lists the order lines under the items heading', () => {
    render(<OrderHistoryDetail orderId='order-1' />)

    const lines = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getAllByRole('listitem')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toHaveTextContent('Blue Shirt')
    expect(lines[1]).toHaveTextContent('Red Shoes')
  })

  it('shows each address in a region named by its heading', () => {
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      within(
        screen.getByRole('region', { name: 'orderHistory.shippingAddress' })
      ).getByText('Ada Lovelace')
    ).toBeInTheDocument()
    expect(
      within(
        screen.getByRole('region', { name: 'orderHistory.billingAddress' })
      ).getByText('Grace Lovelace')
    ).toBeInTheDocument()
  })

  it("puts the order's lines back into the cart", async () => {
    const user = userEvent.setup()
    render(<OrderHistoryDetail orderId='order-1' />)

    const button = screen.getByRole('button', {
      name: 'orderHistory.orderAgain.button',
    })
    await user.click(button)

    expect(handleReorder).toHaveBeenCalledWith('order-1')
    // The cart sheet returns focus here when it closes
    expect(setTrigger).toHaveBeenCalledWith(button)
  })

  it('marks the order-again button disabled and busy while the order is added, keeping it focusable', () => {
    isReorderPending = true
    isAnyReorderPending = true
    render(<OrderHistoryDetail orderId='order-1' />)

    const button = screen.getByRole('button', {
      name: 'orderHistory.orderAgain.adding',
    })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).toBeEnabled()
  })
})
