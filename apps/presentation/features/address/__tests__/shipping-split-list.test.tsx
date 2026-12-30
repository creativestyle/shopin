import { render, screen } from '@testing-library/react'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import { ShippingSplitList } from '../shipping-split-list'

jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      [ns ? `${ns}.${key}` : key, ...Object.values(values ?? {})].join(' '),
}))
jest.mock('../use-format-address-lines', () => ({
  useFormatAddressLines: (address?: { city?: string }) =>
    address?.city ? [address.city] : [],
}))

const price = { regularPriceInCents: 1000, currency: 'EUR' }
const lineItems: LineItemResponse[] = [
  {
    id: 'line-1',
    productId: 'p-1',
    quantity: 3,
    name: 'Shirt',
    price,
    total: price,
    variantAttributes: [{ name: 'size', label: 'Size', value: 'M' }],
  },
]
const method = (name: string) => ({
  shippingMethodId: name.toLowerCase(),
  shippingMethodName: name,
  price,
})

describe('ShippingSplitList', () => {
  it('shows which quantity of which item goes to each address, with its method', () => {
    render(
      <ShippingSplitList
        lineItems={lineItems}
        shippingSplit={[
          {
            key: 'home',
            address: { city: 'Berlin' },
            shippingInfo: method('Express'),
            lines: [{ lineItemId: 'line-1', quantity: 2 }],
          },
          {
            key: 'gift',
            address: { city: 'Hamburg' },
            shippingInfo: method('Standard'),
            lines: [{ lineItemId: 'line-1', quantity: 1 }],
          },
        ]}
      />
    )

    const home = screen.getByRole('region', { name: 'shippingSplit.heading 1' })
    const gift = screen.getByRole('region', { name: 'shippingSplit.heading 2' })
    expect(home).toHaveTextContent('Berlin')
    expect(home).toHaveTextContent('shippingSplit.line 2 Shirt (M)')
    expect(home).toHaveTextContent('shippingSplit.method Express')
    expect(gift).toHaveTextContent('Hamburg')
    expect(gift).toHaveTextContent('shippingSplit.line 1 Shirt (M)')
    expect(gift).toHaveTextContent('shippingSplit.method Standard')
  })

  it('leaves the methods out when asked', () => {
    render(
      <ShippingSplitList
        lineItems={lineItems}
        showMethods={false}
        shippingSplit={[
          {
            key: 'home',
            address: { city: 'Berlin' },
            shippingInfo: method('Express'),
            lines: [{ lineItemId: 'line-1', quantity: 3 }],
          },
        ]}
      />
    )

    expect(screen.queryByText(/shippingSplit.method/)).not.toBeInTheDocument()
  })
})
