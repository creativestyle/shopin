import { fireEvent, render, screen } from '@testing-library/react'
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
})
