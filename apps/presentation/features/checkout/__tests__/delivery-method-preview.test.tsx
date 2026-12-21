import { render, screen } from '@testing-library/react'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import { DeliveryMethodPreview } from '../components/delivery-method/delivery-method-preview'

let mockCart: CartResponse
let mockShippingMethods: unknown[] = []

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
  useLocale: () => 'en-US',
}))

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: mockCart }),
}))

jest.mock('../hooks/use-shipping-methods', () => ({
  useShippingMethods: () => ({
    data: { shippingMethods: mockShippingMethods },
  }),
}))

const usd = (regularPriceInCents: number) => ({
  regularPriceInCents,
  currency: 'USD',
})

function cartWithShipping(price: BasicPriceResponse): CartResponse {
  return {
    id: 'cart-1',
    lineItems: [],
    subtotal: usd(1000),
    grandTotal: usd(1000),
    currency: 'USD',
    itemCount: 1,
    shippingInfo: {
      shippingMethodId: 'express',
      shippingMethodName: 'Express',
      price,
    },
  }
}

describe('DeliveryMethodPreview', () => {
  beforeEach(() => {
    mockShippingMethods = []
  })

  it('shows the shipping price without a discount', () => {
    mockCart = cartWithShipping(usd(500))

    render(<DeliveryMethodPreview />)

    expect(screen.getByText('+$5.00')).toBeInTheDocument()
    expect(screen.queryByRole('deletion')).not.toBeInTheDocument()
  })

  it('shows the reduced shipping price after the struck full price', () => {
    mockCart = cartWithShipping({ ...usd(500), discountedPriceInCents: 300 })

    render(<DeliveryMethodPreview />)

    const original = screen.getByRole('deletion')
    const reduced = screen.getByRole('insertion')
    expect(original).toHaveTextContent('common.originalPrice +$5.00')
    expect(reduced).toHaveTextContent('common.reducedPrice +$3.00')
    expect(
      original.compareDocumentPosition(reduced) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('shows shipping discounted to nothing as free, after the struck full price', () => {
    mockCart = cartWithShipping({ ...usd(500), discountedPriceInCents: 0 })

    render(<DeliveryMethodPreview />)

    expect(screen.getByRole('deletion')).toHaveTextContent('+$5.00')
    expect(screen.getByRole('insertion')).toHaveTextContent(
      'checkout.deliveryMethod.free'
    )
  })

  // The step card is at 75% opacity on gray-50: gray-700 keeps 5:1, gray-500 drops to 3:1
  it('shows the struck price, delivery time and free shipping threshold in a colour that keeps contrast in the faded card', () => {
    mockCart = cartWithShipping({ ...usd(500), discountedPriceInCents: 300 })
    mockShippingMethods = [
      {
        id: 'express',
        name: 'Express',
        deliveryTime: '1-2 days',
        price: usd(500),
        freeAbove: usd(10000),
      },
    ]

    render(<DeliveryMethodPreview />)

    expect(screen.getByRole('deletion')).toHaveClass('text-gray-700')
    expect(
      screen.getByText('checkout.deliveryMethod.deliveryTime')
    ).toHaveClass('text-gray-700')
    expect(
      screen.getByText('checkout.deliveryMethod.freeShippingThreshold')
    ).toHaveClass('text-gray-700')
  })
})
