import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type {
  DeliveryResponse,
  OrderResponse,
} from '@core/contracts/order/order'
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
  deliveries: [],
  returnItems: [],
}

let deliveries: DeliveryResponse[] | undefined = []

jest.mock('../hooks/use-order-detail', () => ({
  useOrderDetail: () => ({
    order: { ...order, deliveries },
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
  deliveries = []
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

  it.each([
    ['before the first', []],
    ['from a BFF that sends none', undefined],
  ])('shows no deliveries %s', (_, none) => {
    deliveries = none
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      screen.queryByRole('region', { name: 'orderHistory.deliveries' })
    ).not.toBeInTheDocument()
  })

  it('lists each delivery with its items and every parcel', () => {
    deliveries = [
      {
        id: 'delivery-1',
        createdAt: '2026-01-02T00:00:00.000Z',
        items: [{ lineItemId: 'line-1', quantity: 1 }],
        parcels: [
          {
            id: 'parcel-1',
            trackingNumber: 'DHL123',
            carrier: 'DHL',
            trackingUrl: 'https://carrier.example/track?id=DHL123',
          },
        ],
      },
      {
        id: 'delivery-2',
        createdAt: '2026-01-03T00:00:00.000Z',
        items: [
          { lineItemId: 'line-2', quantity: 2 },
          { lineItemId: 'not-an-order-line', quantity: 1 },
        ],
        parcels: [
          { id: 'parcel-2', trackingNumber: 'MC456', carrier: 'Courier' },
          { id: 'parcel-3', carrier: 'Courier' },
        ],
      },
    ]
    render(<OrderHistoryDetail orderId='order-1' />)

    const first = screen.getByRole('region', {
      name: 'orderHistory.deliveryNumber 1',
    })
    expect(first).toHaveTextContent('Blue Shirt')
    expect(first).not.toHaveTextContent('Red Shoes')
    expect(
      within(first).getByRole('link', {
        name: 'orderHistory.trackParcelLabel DHL123',
      })
    ).toHaveAttribute('href', 'https://carrier.example/track?id=DHL123')

    const second = screen.getByRole('region', {
      name: 'orderHistory.deliveryNumber 2',
    })
    const [items] = within(second).getAllByRole('list')
    const itemLines = within(items).getAllByRole('listitem')
    expect(itemLines).toHaveLength(1)
    expect(itemLines[0]).toHaveTextContent('Red Shoes')
    const parcels = within(
      within(second).getByRole('list', { name: 'orderHistory.parcels' })
    ).getAllByRole('listitem')
    expect(parcels[0]).toHaveTextContent(
      'Courier · orderHistory.trackingNumber MC456'
    )
    expect(within(parcels[0]).queryByRole('link')).not.toBeInTheDocument()
    expect(parcels[1]).toHaveTextContent(
      'Courier · orderHistory.trackingPending'
    )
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
