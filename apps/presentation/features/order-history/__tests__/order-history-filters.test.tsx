import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { OrderHistoryFilters } from '../components/order-history-filters'

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) => `${ns}.${key}`,
}))

const props = {
  hasFilters: false,
  onOrderNumberChange: jest.fn(),
  onStatusChange: jest.fn(),
  onClear: jest.fn(),
}

// Radix Select's pointer and scroll calls, which jsdom lacks
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  Element.prototype.scrollIntoView = () => {}
})

beforeEach(() => {
  jest.clearAllMocks()
})

const input = () => screen.getByLabelText('orderHistory.filters.orderNumber')

describe('OrderHistoryFilters', () => {
  it('keeps the order-number field and its focus when the search is applied', () => {
    const { rerender } = render(<OrderHistoryFilters {...props} />)
    const field = input()
    field.focus()
    fireEvent.change(field, { target: { value: '1001' } })
    fireEvent.submit(field)

    expect(props.onOrderNumberChange).toHaveBeenCalledWith('1001')
    rerender(
      <OrderHistoryFilters
        {...props}
        orderNumber='1001'
        hasFilters
      />
    )
    expect(input()).toBe(field)
    expect(field).toHaveFocus()
    expect(field).toHaveValue('1001')
  })

  it("follows the URL's order number when the filters are cleared", () => {
    const { rerender } = render(
      <OrderHistoryFilters
        {...props}
        orderNumber='1001'
        hasFilters
      />
    )
    expect(input()).toHaveValue('1001')

    rerender(<OrderHistoryFilters {...props} />)

    expect(input()).toHaveValue('')
  })

  it('filters by the chosen status and by none for all statuses', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<OrderHistoryFilters {...props} />)

    await user.click(
      screen.getByRole('combobox', { name: 'orderHistory.filters.status' })
    )
    await user.click(
      screen.getByRole('option', { name: 'orderHistory.orderState.Shipped' })
    )
    expect(props.onStatusChange).toHaveBeenLastCalledWith('Shipped')

    rerender(
      <OrderHistoryFilters
        {...props}
        status='Shipped'
        hasFilters
      />
    )
    await user.click(
      screen.getByRole('combobox', { name: 'orderHistory.filters.status' })
    )
    await user.click(
      screen.getByRole('option', { name: 'orderHistory.filters.allStatuses' })
    )
    expect(props.onStatusChange).toHaveBeenLastCalledWith(undefined)
    expect(props.onStatusChange).toHaveBeenCalledTimes(2)
  })
})
