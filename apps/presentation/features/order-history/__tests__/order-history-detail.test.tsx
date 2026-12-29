import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type {
  DeliveryResponse,
  OrderResponse,
} from '@core/contracts/order/order'
import { expectNoAxeViolations } from '@/test-utils/axe'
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
      total: price,
    },
    {
      id: 'line-2',
      productId: 'product-2',
      name: 'Red Shoes',
      quantity: 2,
      price,
      total: { ...price, regularPriceInCents: 4000 },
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

let mockOrder: OrderResponse = order

jest.mock('../hooks/use-order-detail', () => ({
  useOrderDetail: () => ({ order: mockOrder, isLoading: false, error: null }),
}))

/** The value a description list gives for `term`. */
function valueOf(container: HTMLElement, term: string) {
  return within(container).getByText(term, { selector: 'dt' })
    .nextElementSibling as HTMLElement
}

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

jest.mock('@/features/wishlist/wishlist-toggle-button', () => ({
  WishlistToggleButton: ({ productId }: { productId: string }) => (
    <button type='button'>wishlist {productId}</button>
  ),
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
  beforeEach(() => {
    mockOrder = order
  })

  it('lists the order lines under the items heading', () => {
    render(<OrderHistoryDetail orderId='order-1' />)

    const lines = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getAllByRole('listitem')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toHaveTextContent('Blue Shirt')
    expect(lines[1]).toHaveTextContent('Red Shoes')
  })

  it('shows each address in a region named by its heading under more details', async () => {
    const user = userEvent.setup()
    render(<OrderHistoryDetail orderId='order-1' />)
    await user.click(
      screen.getByRole('button', { name: 'orderHistory.moreDetails' })
    )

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

  it('shows an order shipped to several addresses: its shipping summed, each address under more details one heading level down', async () => {
    const method = (cents: number) => ({
      shippingMethodId: 'express',
      shippingMethodName: 'Express',
      price: { regularPriceInCents: cents, currency: 'EUR' },
    })
    mockOrder = {
      ...order,
      shippingSplit: [
        {
          key: 'home',
          address,
          shippingInfo: method(300),
          lines: [{ lineItemId: 'line-2', quantity: 2 }],
        },
        {
          key: 'gift',
          address: { ...address, city: 'Brooklyn' },
          shippingInfo: method(500),
          lines: [{ lineItemId: 'line-1', quantity: 1 }],
        },
      ],
    }

    const user = userEvent.setup()
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      screen.getByText('orderHistory.shippingCost').parentElement
    ).toHaveTextContent('€8.00')
    await user.click(
      screen.getByRole('button', { name: 'orderHistory.moreDetails' })
    )
    const shipping = screen.getByRole('region', {
      name: 'orderHistory.shippingAddress',
    })
    expect(within(shipping).getAllByRole('heading', { level: 5 })).toHaveLength(
      2
    )
    expect(
      within(shipping).getByRole('region', { name: 'shippingSplit.heading 2' })
    ).toHaveTextContent('Brooklyn')
  })

  it('shows each line with its unit price, quantity and line total', () => {
    render(<OrderHistoryDetail orderId='order-1' />)

    const line = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getAllByRole('listitem')[1]
    expect(line).toHaveTextContent(
      'orderHistory.unitPrice: orderHistory.perUnit €20.00'
    )
    expect(valueOf(line, 'orderHistory.quantity:')).toHaveTextContent('2')
    expect(valueOf(line, 'orderHistory.lineTotal')).toHaveTextContent('€40.00')
  })

  it('shows no unit price beside the total of a single item', () => {
    render(<OrderHistoryDetail orderId='order-1' />)

    const line = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getAllByRole('listitem')[0]
    expect(line).not.toHaveTextContent('orderHistory.perUnit')
    expect(valueOf(line, 'orderHistory.lineTotal')).toHaveTextContent('€20.00')
  })

  it('offers to save each line to the wishlist', () => {
    render(<OrderHistoryDetail orderId='order-1' />)

    const line = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getAllByRole('listitem')[0]
    expect(
      within(line).getByRole('button', { name: 'wishlist product-1' })
    ).toBeInTheDocument()
  })

  it('shows the regular and the reduced total, and the reduced unit price, of a discounted line', () => {
    mockOrder = {
      ...order,
      lineItems: [
        {
          ...order.lineItems[1],
          price: { ...price, discountedPriceInCents: 1500 },
          // Less than two reduced units: a cart discount on top
          total: {
            ...price,
            regularPriceInCents: 4000,
            discountedPriceInCents: 2800,
          },
        },
      ],
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    const [line] = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getAllByRole('listitem')
    const total = valueOf(line, 'orderHistory.lineTotal')
    expect(total.querySelector('del')).toHaveTextContent('€40.00')
    expect(total.querySelector('ins')).toHaveTextContent('€28.00')
    expect(total.querySelector('ins')?.parentElement).toHaveClass(
      'text-primary'
    )
    expect(line).toHaveTextContent('orderHistory.perUnit €15.00')
  })

  it('shows the discount, and its applied codes apart from the amount', () => {
    mockOrder = {
      ...order,
      discountAmount: { regularPriceInCents: 500, currency: 'EUR' },
      discountCodes: [
        { id: 'code-1', code: 'SAVE5', applied: true },
        { id: 'code-2', code: 'OLD', applied: false, reason: 'inactive' },
      ],
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    const summary = screen.getByRole('region', {
      name: 'orderHistory.orderSummary',
    })
    expect(within(summary).getByText('orderHistory.discount')).toBeVisible()
    expect(within(summary).getByText('-€5.00')).toBeVisible()
    expect(
      screen.getByText('orderHistory.discountCodes SAVE5')
    ).toBeInTheDocument()
  })

  it('sums up the order with subtotal, shipping cost, tax and total', () => {
    mockOrder = {
      ...order,
      subtotal: { regularPriceInCents: 6000, currency: 'EUR' },
      tax: { regularPriceInCents: 480, currency: 'EUR' },
      grandTotal: { regularPriceInCents: 6980, currency: 'EUR' },
      shippingInfo: {
        shippingMethodId: 'standard',
        shippingMethodName: 'Standard',
        price: { regularPriceInCents: 500, currency: 'EUR' },
      },
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    const summary = screen.getByRole('region', {
      name: 'orderHistory.orderSummary',
    })
    expect(valueOf(summary, 'orderHistory.subtotal')).toHaveTextContent(
      '€60.00'
    )
    expect(valueOf(summary, 'orderHistory.shippingCost')).toHaveTextContent(
      '€5.00'
    )
    expect(valueOf(summary, 'orderHistory.tax')).toHaveTextContent('€4.80')
    expect(
      within(summary).getByText('orderHistory.total').closest('div')
    ).toHaveTextContent(
      /^orderHistory\.total\s*\(orderHistory\.taxNote\)\s*€69\.80$/
    )
  })

  const shippingInfo = {
    shippingMethodId: 'standard',
    shippingMethodName: 'Standard',
    price: { regularPriceInCents: 500, currency: 'EUR' },
  }
  const summaryOf = () =>
    screen.getByRole('region', { name: 'orderHistory.orderSummary' })
  const termOf = (term: string) =>
    within(summaryOf()).getByText(term, { selector: 'dt' })

  it('shows a discount on the order total after shipping and the item discount', () => {
    mockOrder = {
      ...order,
      discountAmount: { regularPriceInCents: 1650, currency: 'EUR' },
      discountOnTotal: { regularPriceInCents: 650, currency: 'EUR' },
      shippingInfo,
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(valueOf(summaryOf(), 'orderHistory.discount')).toHaveTextContent(
      '-€10.00'
    )
    expect(
      valueOf(summaryOf(), 'orderHistory.orderDiscount')
    ).toHaveTextContent('-€6.50')
    const [shipping, discount, orderDiscount] = [
      'orderHistory.shippingCost',
      'orderHistory.discount',
      'orderHistory.orderDiscount',
    ].map(termOf)
    expect(
      shipping.compareDocumentPosition(discount) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(
      discount.compareDocumentPosition(orderDiscount) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it.each<[string, Partial<OrderResponse>, string]>([
    [
      'an item discount',
      {
        discountAmount: { regularPriceInCents: 1000, currency: 'EUR' },
        shippingInfo,
      },
      'orderHistory.discount',
    ],
    [
      'only an order discount',
      {
        discountAmount: { regularPriceInCents: 650, currency: 'EUR' },
        discountOnTotal: { regularPriceInCents: 650, currency: 'EUR' },
        shippingInfo,
      },
      'orderHistory.orderDiscount',
    ],
    [
      'only a shipping discount',
      {
        discountAmount: { regularPriceInCents: 500, currency: 'EUR' },
        shippingInfo: {
          ...shippingInfo,
          price: { ...shippingInfo.price, discountedPriceInCents: 0 },
        },
      },
      'orderHistory.shippingCost',
    ],
  ])(
    'lists the applied codes under the row they reduce, with %s',
    (_, discounts, term) => {
      mockOrder = {
        ...order,
        ...discounts,
        discountCodes: [{ id: 'code-1', code: 'SAVE10', applied: true }],
      }
      render(<OrderHistoryDetail orderId='order-1' />)

      expect(termOf(term)).toContainElement(
        screen.getByText('orderHistory.discountCodes SAVE10')
      )
    }
  )

  it('lists no codes without a discount amount', () => {
    mockOrder = {
      ...order,
      shippingInfo,
      discountCodes: [{ id: 'code-1', code: 'SAVE10', applied: true }],
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      screen.queryByText('orderHistory.discountCodes SAVE10')
    ).not.toBeInTheDocument()
  })

  it('shows a shipping saving as the struck full price and the reduced one, with no discount row', () => {
    mockOrder = {
      ...order,
      discountAmount: { regularPriceInCents: 500, currency: 'EUR' },
      shippingInfo: {
        ...shippingInfo,
        price: { ...shippingInfo.price, discountedPriceInCents: 0 },
      },
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    const shipping = valueOf(summaryOf(), 'orderHistory.shippingCost')
    expect(within(shipping).getByRole('deletion')).toHaveTextContent(
      'common.originalPrice €5.00'
    )
    expect(within(shipping).getByRole('insertion')).toHaveTextContent(
      'common.reducedPrice €0.00'
    )
    expect(within(shipping).getByRole('deletion')).toHaveClass('text-gray-500')
    expect(
      within(summaryOf()).queryByText('orderHistory.discount', {
        selector: 'dt',
      })
    ).not.toBeInTheDocument()
  })

  it('shows no discount row without a discount', () => {
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(screen.queryByText(/orderHistory\.discount/)).not.toBeInTheDocument()
  })

  it('names the current state, also one the progress steps do not show', () => {
    mockOrder = { ...order, orderState: 'Delivered' }
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      within(
        screen.getByRole('region', { name: 'orderHistory.orderStatus' })
      ).getByText('orderHistory.orderState.Delivered')
    ).toBeVisible()
  })

  it("shows the platform's variant labels as given", () => {
    mockOrder = {
      ...order,
      lineItems: [
        {
          ...order.lineItems[0],
          attributes: { color: 'Blue' },
          variantAttributes: [
            { name: 'shoeSize', label: 'Shoe size in cm', value: '27' },
          ],
        },
      ],
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    const line = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getByRole('listitem')
    expect(valueOf(line, 'Shoe size in cm:')).toHaveTextContent('27')
    expect(within(line).queryByText('Blue')).not.toBeInTheDocument()
  })

  it('labels attribute keys as the cart does when the platform gives no labels', () => {
    mockOrder = {
      ...order,
      lineItems: [
        {
          ...order.lineItems[0],
          attributes: { Color: 'Blue', fabric: 'Silk' },
        },
      ],
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    const line = within(
      screen.getByRole('list', { name: 'orderHistory.items' })
    ).getByRole('listitem')
    expect(valueOf(line, 'cart.item.color:')).toHaveTextContent('Blue')
    expect(valueOf(line, 'fabric:')).toHaveTextContent('Silk')
  })

  it.each([
    ['before the first', []],
    ['from a BFF that sends none', undefined],
  ])('shows no deliveries %s', (_, none) => {
    // An older BFF's order has no `deliveries` at all
    mockOrder = { ...order, deliveries: none } as OrderResponse
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      screen.queryByRole('region', { name: 'orderHistory.deliveries' })
    ).not.toBeInTheDocument()
  })

  /** The delivery card under the heading `name`. */
  const deliveryCard = (name: string) =>
    screen.getByRole('heading', { name }).closest('li') as HTMLElement

  it('lists each delivery with the items and quantities it sent and every parcel', () => {
    const deliveries: DeliveryResponse[] = [
      {
        id: 'delivery-1',
        createdAt: '2026-01-02T12:00:00.000Z',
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
        createdAt: '2026-01-03T12:00:00.000Z',
        // line-2 is ordered twice and sent once here
        items: [
          { lineItemId: 'line-2', quantity: 1 },
          { lineItemId: 'not-an-order-line', quantity: 1 },
        ],
        parcels: [
          { id: 'parcel-2', trackingNumber: 'MC456', carrier: 'Courier' },
          { id: 'parcel-3', carrier: 'Courier' },
          { id: 'parcel-4', trackingUrl: 'https://carrier.example/p4' },
        ],
      },
    ]
    mockOrder = { ...order, deliveries }
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      within(
        screen.getByRole('region', { name: 'orderHistory.deliveries' })
      ).getAllByRole('heading', { level: 4 })
    ).toHaveLength(2)

    const first = deliveryCard('orderHistory.deliveryNumber 1')
    expect(first).toHaveTextContent('Blue Shirt')
    expect(first).not.toHaveTextContent('Red Shoes')
    expect(first).toHaveTextContent('orderHistory.deliveryShippedOn 01/02/2026')
    expect(
      within(first).getByRole('link', {
        name: 'orderHistory.trackParcelLabel DHL123',
      })
    ).toHaveAttribute('href', 'https://carrier.example/track?id=DHL123')

    const second = deliveryCard('orderHistory.deliveryNumber 2')
    const [items] = within(second).getAllByRole('list')
    const itemLines = within(items).getAllByRole('listitem')
    expect(itemLines).toHaveLength(1)
    expect(itemLines[0]).toHaveTextContent('Red Shoes')
    expect(itemLines[0]).toHaveTextContent('orderHistory.quantity: 1')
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
    expect(parcels[2]).not.toHaveTextContent('orderHistory.trackingPending')
    expect(
      within(parcels[2]).getByRole('link', {
        name: 'orderHistory.trackParcelNewTab',
      })
    ).toHaveAttribute('href', 'https://carrier.example/p4')
  })

  describe('of an order shipped to several addresses', () => {
    const delivery = (
      id: string,
      shippingKey: string | undefined,
      lineItemId: string,
      parcels: DeliveryResponse['parcels'] = []
    ): DeliveryResponse => ({
      id,
      createdAt: '2026-01-02T12:00:00.000Z',
      shippingKey,
      items: [{ lineItemId, quantity: 1 }],
      parcels,
    })
    const split: OrderResponse = {
      ...order,
      shippingSplit: [
        {
          key: 'home',
          address,
          lines: [
            { lineItemId: 'line-1', quantity: 1 },
            { lineItemId: 'line-2', quantity: 1 },
          ],
        },
        {
          key: 'gift',
          address: { ...address, city: 'Boston' },
          lines: [{ lineItemId: 'line-2', quantity: 1 }],
        },
      ],
    }
    const groupHeadings = () =>
      within(
        screen.getByRole('region', { name: 'orderHistory.deliveries' })
      ).getAllByRole('heading', { level: 4 })
    const under = (group: HTMLElement) =>
      within(group.closest('li') as HTMLElement)
        .getAllByRole('heading', { level: 5 })
        .map((heading) => heading.textContent)

    it('lists the deliveries under the address each went to, numbered across the order, and those naming none after them', async () => {
      mockOrder = {
        ...split,
        deliveries: [
          delivery('delivery-1', 'home', 'line-1'),
          delivery('delivery-2', 'gift', 'line-2', [
            {
              id: 'parcel-1',
              trackingNumber: 'DHL123',
              carrier: 'DHL',
              trackingUrl: 'https://carrier.example/track?id=DHL123',
            },
          ]),
          delivery('delivery-3', 'home', 'line-2'),
          delivery('delivery-4', undefined, 'line-1'),
        ],
      }
      const { container } = render(<OrderHistoryDetail orderId='order-1' />)

      const groups = groupHeadings()
      expect(groups).toHaveLength(3)
      expect(groups[0]).toHaveTextContent(
        'orderHistory.deliveriesTo Ada Lovelace, Main Street 1, 10001 New York'
      )
      expect(groups[1]).toHaveTextContent(
        'orderHistory.deliveriesTo Ada Lovelace, Main Street 1, 10001 Boston'
      )
      expect(groups[2]).toHaveTextContent('orderHistory.otherDeliveries')
      expect(under(groups[0])).toEqual([
        'orderHistory.deliveryNumber 1',
        'orderHistory.deliveryNumber 3',
      ])
      expect(under(groups[1])).toEqual(['orderHistory.deliveryNumber 2'])
      expect(under(groups[2])).toEqual(['orderHistory.deliveryNumber 4'])
      const gift = deliveryCard('orderHistory.deliveryNumber 2')
      expect(gift).toHaveTextContent('Red Shoes')
      expect(
        within(gift).getByRole('link', {
          name: 'orderHistory.trackParcelLabel DHL123',
        })
      ).toHaveAttribute('href', 'https://carrier.example/track?id=DHL123')
      await expectNoAxeViolations(container)
    })

    it('lists no address that has not shipped yet', () => {
      mockOrder = {
        ...split,
        deliveries: [delivery('delivery-1', 'gift', 'line-2')],
      }
      render(<OrderHistoryDetail orderId='order-1' />)

      const groups = groupHeadings()
      expect(groups).toHaveLength(1)
      expect(groups[0]).toHaveTextContent(
        'orderHistory.deliveriesTo Ada Lovelace, Main Street 1, 10001 Boston'
      )
      expect(under(groups[0])).toEqual(['orderHistory.deliveryNumber 1'])
    })
  })

  it('shows no empty item or parcel list in a delivery', () => {
    mockOrder = {
      ...order,
      deliveries: [
        {
          id: 'delivery-1',
          createdAt: '2026-01-02T12:00:00.000Z',
          items: [{ lineItemId: 'not-an-order-line', quantity: 1 }],
          parcels: [],
        },
      ],
    }
    render(<OrderHistoryDetail orderId='order-1' />)

    expect(
      within(deliveryCard('orderHistory.deliveryNumber 1')).queryByRole('list')
    ).not.toBeInTheDocument()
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
