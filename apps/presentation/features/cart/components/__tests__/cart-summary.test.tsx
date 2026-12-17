import { render, screen } from '@testing-library/react'
import type { CartResponse } from '@core/contracts/cart/cart'
import { CartSummary } from '../cart-summary'

const mockPromoCodeSection = jest.fn()
jest.mock('../promo-code-section', () => ({
  PromoCodeSection: (props: unknown) => {
    mockPromoCodeSection(props)
    return <div data-testid='promo-code-section' />
  },
}))

const eur = (regularPriceInCents: number) => ({
  regularPriceInCents,
  currency: 'EUR',
  fractionDigits: 2,
})

function createCart(overrides: Partial<CartResponse> = {}): CartResponse {
  return {
    id: 'cart-1',
    lineItems: [],
    subtotal: eur(3000),
    grandTotal: eur(3000),
    currency: 'EUR',
    itemCount: 3,
    ...overrides,
  }
}

const rowOf = (label: string) => screen.getByText(label).parentElement

describe('CartSummary', () => {
  beforeEach(() => mockPromoCodeSection.mockClear())

  it('shows the subtotal, the discount as a deduction, shipping and the grand total', () => {
    render(
      <CartSummary
        cart={createCart({
          discountAmount: eur(1000),
          shippingInfo: {
            shippingMethodId: 'express',
            shippingMethodName: 'Express',
            price: eur(500),
          },
          grandTotal: eur(2500),
        })}
      />
    )

    expect(rowOf('cart.summary.subtotal')).toHaveTextContent('€30.00')
    expect(rowOf('cart.summary.discount')).toHaveTextContent('-€10.00')
    expect(rowOf('cart.summary.shipping')).toHaveTextContent('€5.00')
    expect(
      screen.getByText('cart.summary.total').closest('div')?.parentElement
    ).toHaveTextContent('€25.00')
  })

  it('hides the discount row without a discount', () => {
    render(<CartSummary cart={createCart()} />)

    expect(screen.queryByText('cart.summary.discount')).not.toBeInTheDocument()
  })

  it('hides the discount row when the discount is 0', () => {
    render(<CartSummary cart={createCart({ discountAmount: eur(0) })} />)

    expect(screen.queryByText('cart.summary.discount')).not.toBeInTheDocument()
  })

  it('shows a placeholder for shipping until a method is chosen', () => {
    render(<CartSummary cart={createCart()} />)

    expect(rowOf('cart.summary.shipping')).toHaveTextContent(
      'cart.summary.shippingAtCheckout'
    )
  })

  it("adds each address's shipping of a split cart once", () => {
    const method = (cents: number) => ({
      shippingMethodId: 'express',
      shippingMethodName: 'Express',
      price: eur(cents),
    })
    render(
      <CartSummary
        cart={createCart({
          shippingSplit: [
            { key: 'home', address: {}, lines: [], shippingInfo: method(300) },
            { key: 'gift', address: {}, lines: [], shippingInfo: method(500) },
          ],
        })}
      />
    )

    expect(rowOf('cart.summary.shipping')).toHaveTextContent('€8.00')
  })

  it('shows no shipping amount while an address of a split cart has no method', () => {
    render(
      <CartSummary
        cart={createCart({
          shippingSplit: [
            {
              key: 'home',
              address: {},
              lines: [],
              shippingInfo: {
                shippingMethodId: 'express',
                shippingMethodName: 'Express',
                price: eur(300),
              },
            },
            { key: 'gift', address: {}, lines: [] },
          ],
        })}
      />
    )

    expect(rowOf('cart.summary.shipping')).toHaveTextContent(
      'cart.summary.shippingAtCheckout'
    )
  })

  it('hands the applied codes to the promo code section', () => {
    const discountCodes = [{ id: 'dc-1', code: 'SAVE10', applied: true }]
    render(<CartSummary cart={createCart({ discountCodes })} />)

    expect(mockPromoCodeSection).toHaveBeenCalledWith(
      expect.objectContaining({ appliedCodes: discountCodes })
    )
  })

  it('leaves the promo code section out when showPromoCode is false', () => {
    render(
      <CartSummary
        cart={createCart()}
        showPromoCode={false}
      />
    )

    expect(screen.queryByTestId('promo-code-section')).not.toBeInTheDocument()
  })
})
