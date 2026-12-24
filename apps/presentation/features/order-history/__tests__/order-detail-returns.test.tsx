import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { OrderResponse } from '@core/contracts/order/order'
import type { ReturnOptionsResponse } from '@core/contracts/order/return'
import { OrderDetailReturns } from '../components/order-detail-returns'
import { ReturnRefusedError } from '../lib/return-refused-error'

// Radix measures the checkbox
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}))

jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      `${ns}.${key}${values ? ` ${Object.values(values).join(' ')}` : ''}`,
}))

// Radix Select does not open in jsdom: a native one with the same props
jest.mock('@/components/ui/select', () => ({
  Select: ({
    label,
    value,
    options,
    onValueChange,
  }: {
    label: string
    value?: string
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) => (
    <select
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value='' />
      {options.map((o) => (
        <option
          key={o.value}
          value={o.value}
        >
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

const createReturn = jest.fn()

jest.mock('../hooks/use-create-return', () => ({
  useCreateReturn: () => ({ createReturn, isPending: false }),
}))

const price = { regularPriceInCents: 2000, currency: 'EUR' }
const priced = { price, total: price }

const returnOptions: ReturnOptionsResponse = {
  windowDays: 14,
  cost: { regularPriceInCents: 0, currency: 'EUR' },
  lines: [
    {
      lineItemId: 'line-1',
      returnableQuantity: 2,
      returnUntil: '2026-12-24',
      windowOpen: true,
    },
    {
      lineItemId: 'line-2',
      returnableQuantity: 0,
      returnUntil: '2026-11-30',
      windowOpen: false,
    },
  ],
}

const order = (rest: Partial<OrderResponse> = {}): OrderResponse => ({
  id: 'order-1',
  orderNumber: '1001',
  createdAt: '2026-01-01T00:00:00.000Z',
  orderState: 'Delivered',
  lineItems: [
    {
      id: 'line-1',
      productId: 'p-1',
      name: 'Blue Shirt',
      quantity: 2,
      ...priced,
    },
    {
      id: 'line-2',
      productId: 'p-2',
      name: 'Red Shoes',
      quantity: 1,
      ...priced,
    },
  ],
  subtotal: price,
  grandTotal: price,
  currency: 'EUR',
  itemCount: 3,
  deliveries: [],
  returnItems: [],
  ...rest,
})

const returned = (
  id: string,
  lineItemId: string,
  status: 'requested' | 'received' | 'refunded' | 'notRefunded'
) => ({
  id,
  lineItemId,
  quantity: 1,
  reason: 'damaged' as const,
  status,
  createdAt: '2026-01-10T00:00:00.000Z',
})

beforeEach(() => {
  createReturn.mockReset()
})

describe('OrderDetailReturns', () => {
  it('shows nothing for an order that cannot be returned and has no return', () => {
    const { container } = render(
      <OrderDetailReturns
        order={order({ orderState: 'Shipped' })}
        locale='en'
      />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the return window and cost before anything is chosen', () => {
    render(
      <OrderDetailReturns
        order={order({ returnOptions })}
        locale='en'
      />
    )

    const section = screen.getByRole('region', {
      name: 'orderHistory.returns.title',
    })
    expect(section).toHaveTextContent('orderHistory.returns.window 14')
    expect(section).toHaveTextContent(
      'orderHistory.returns.cost orderHistory.returns.free'
    )
    expect(
      within(section).getByRole('button', {
        name: 'orderHistory.returns.start',
      })
    ).toBeInTheDocument()
  })

  it('shows the status of each returned item', () => {
    render(
      <OrderDetailReturns
        order={order({
          returnItems: [
            returned('r-1', 'line-1', 'requested'),
            returned('r-2', 'line-1', 'received'),
            returned('r-3', 'line-2', 'refunded'),
            returned('r-4', 'line-2', 'notRefunded'),
          ],
        })}
        locale='en'
      />
    )

    const items = within(
      screen.getByRole('list', { name: 'orderHistory.returns.returnedItems' })
    ).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('orderHistory.returns.status.requested'),
      expect.stringContaining('orderHistory.returns.status.received'),
      expect.stringContaining('orderHistory.returns.status.refunded'),
      expect.stringContaining('orderHistory.returns.status.notRefunded'),
    ])
    expect(items[0]).toHaveTextContent(
      'orderHistory.returns.itemLine 1 Blue Shirt'
    )
    expect(
      screen.queryByRole('button', { name: 'orderHistory.returns.start' })
    ).not.toBeInTheDocument()
  })

  it('offers no return once nothing can go back', () => {
    render(
      <OrderDetailReturns
        order={order({
          returnOptions: {
            ...returnOptions,
            lines: returnOptions.lines.map((l) => ({
              ...l,
              returnableQuantity: 0,
            })),
          },
        })}
        locale='en'
      />
    )

    expect(
      screen.queryByRole('button', { name: 'orderHistory.returns.start' })
    ).not.toBeInTheDocument()
  })
})

describe('the return dialog', () => {
  async function openDialog() {
    const user = userEvent.setup()
    render(
      <OrderDetailReturns
        order={order({ returnOptions })}
        locale='en'
      />
    )
    await user.click(
      screen.getByRole('button', { name: 'orderHistory.returns.start' })
    )
    return { user, dialog: screen.getByRole('dialog') }
  }

  it('keeps header, body and footer as the dialog’s own children, so the body scrolls between them', async () => {
    const { dialog } = await openDialog()

    for (const slot of ['dialog-header', 'dialog-body', 'dialog-footer']) {
      expect(
        dialog.querySelector(`:scope > [data-slot=${slot}]`)
      ).toBeInTheDocument()
    }
  })

  it('shows each line’s last return day, and why a line cannot go back', async () => {
    const { dialog } = await openDialog()

    expect(dialog).toHaveTextContent(
      'orderHistory.returns.returnUntil 12/24/2026'
    )
    expect(dialog).toHaveTextContent('orderHistory.returns.windowClosed')
  })

  it('describes each line’s checkbox by its last return day, or why it cannot go back', async () => {
    const { dialog } = await openDialog()

    expect(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Blue Shirt',
      })
    ).toHaveAccessibleDescription('orderHistory.returns.returnUntil 12/24/2026')
    expect(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Red Shoes',
      })
    ).toHaveAccessibleDescription('orderHistory.returns.windowClosed')
  })

  it('requests the chosen items in the chosen quantity, for the reason given', async () => {
    createReturn.mockResolvedValue({ success: true, data: order() })
    const { user, dialog } = await openDialog()
    const submit = within(dialog).getByRole('button', {
      name: 'orderHistory.returns.submit',
    })
    expect(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Red Shoes',
      })
    ).toBeDisabled()

    await user.click(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Blue Shirt',
      })
    )
    expect(submit).toBeDisabled()
    await user.selectOptions(
      within(dialog).getByRole('combobox', {
        name: 'orderHistory.returns.reason',
      }),
      'doesNotFit'
    )
    await user.click(
      within(
        within(dialog).getByRole('group', {
          name: 'orderHistory.returns.quantity Blue Shirt',
        })
      ).getByRole('button', { name: /increaseTo/ })
    )
    await user.click(submit)

    expect(createReturn).toHaveBeenCalledWith({
      items: [{ lineItemId: 'line-1', quantity: 2 }],
      reason: 'doesNotFit',
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says why the shop refused the return', async () => {
    createReturn.mockResolvedValue({
      success: false,
      error: new ReturnRefusedError('RETURN_WINDOW_CLOSED'),
    })
    const { user, dialog } = await openDialog()

    await user.click(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Blue Shirt',
      })
    )
    await user.selectOptions(
      within(dialog).getByRole('combobox', {
        name: 'orderHistory.returns.reason',
      }),
      'damaged'
    )
    await user.click(
      within(dialog).getByRole('button', {
        name: 'orderHistory.returns.submit',
      })
    )

    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'orderHistory.returns.errors.RETURN_WINDOW_CLOSED'
    )
  })

  it('keeps the refusal on screen when the reloaded order has nothing left to return, then focuses the section', async () => {
    createReturn.mockResolvedValue({
      success: false,
      error: new ReturnRefusedError('RETURN_WINDOW_CLOSED'),
    })
    const user = userEvent.setup()
    const { rerender } = render(
      <OrderDetailReturns
        order={order({ returnOptions })}
        locale='en'
      />
    )
    await user.click(
      screen.getByRole('button', { name: 'orderHistory.returns.start' })
    )
    const dialog = screen.getByRole('dialog')
    await user.click(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Blue Shirt',
      })
    )
    await user.selectOptions(
      within(dialog).getByRole('combobox', {
        name: 'orderHistory.returns.reason',
      }),
      'damaged'
    )
    await user.click(
      within(dialog).getByRole('button', {
        name: 'orderHistory.returns.submit',
      })
    )

    // The reload after the refusal: the window closed meanwhile
    rerender(
      <OrderDetailReturns
        order={order({
          returnOptions: {
            ...returnOptions,
            lines: returnOptions.lines.map((l) => ({
              ...l,
              returnableQuantity: 0,
              windowOpen: false,
            })),
          },
        })}
        locale='en'
      />
    )

    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'orderHistory.returns.errors.RETURN_WINDOW_CLOSED'
    )
    expect(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Blue Shirt',
      })
    ).not.toBeChecked()
    expect(
      within(dialog).getByRole('button', {
        name: 'orderHistory.returns.submit',
      })
    ).toBeDisabled()

    await user.click(
      within(dialog).getByRole('button', {
        name: 'orderHistory.returns.cancel',
      })
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'orderHistory.returns.start' })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'orderHistory.returns.title' })
    ).toHaveFocus()
  })

  it('lowers a picked quantity to what the reloaded order still allows', async () => {
    createReturn.mockResolvedValue({
      success: false,
      error: new ReturnRefusedError('RETURN_QUANTITY_EXCEEDED'),
    })
    const user = userEvent.setup()
    const { rerender } = render(
      <OrderDetailReturns
        order={order({ returnOptions })}
        locale='en'
      />
    )
    await user.click(
      screen.getByRole('button', { name: 'orderHistory.returns.start' })
    )
    const dialog = screen.getByRole('dialog')
    await user.click(
      within(dialog).getByRole('checkbox', {
        name: 'orderHistory.returns.selectItem Blue Shirt',
      })
    )
    await user.click(
      within(
        within(dialog).getByRole('group', {
          name: 'orderHistory.returns.quantity Blue Shirt',
        })
      ).getByRole('button', { name: /increaseTo/ })
    )
    await user.selectOptions(
      within(dialog).getByRole('combobox', {
        name: 'orderHistory.returns.reason',
      }),
      'damaged'
    )
    await user.click(
      within(dialog).getByRole('button', {
        name: 'orderHistory.returns.submit',
      })
    )

    // Another tab returned one meanwhile
    rerender(
      <OrderDetailReturns
        order={order({
          returnOptions: {
            ...returnOptions,
            lines: returnOptions.lines.map((l) =>
              l.lineItemId === 'line-1' ? { ...l, returnableQuantity: 1 } : l
            ),
          },
        })}
        locale='en'
      />
    )
    createReturn.mockResolvedValue({ success: true, data: order() })
    await user.click(
      within(dialog).getByRole('button', {
        name: 'orderHistory.returns.submit',
      })
    )

    expect(createReturn).toHaveBeenLastCalledWith({
      items: [{ lineItemId: 'line-1', quantity: 1 }],
      reason: 'damaged',
    })
  })
})
