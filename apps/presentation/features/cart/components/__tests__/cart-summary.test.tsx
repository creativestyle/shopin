import { render, screen, within } from '@testing-library/react'
import type { CartResponse } from '@core/contracts/cart/cart'
import { CartSummary } from '../cart-summary'
import { expectNoAxeViolations } from '@/test-utils/axe'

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

  it('shows a shipping saving as the struck full price and the reduced one, not as a discount', () => {
    render(
      <CartSummary
        cart={createCart({
          discountAmount: eur(500),
          shippingInfo: {
            shippingMethodId: 'express',
            shippingMethodName: 'Express',
            price: { ...eur(500), discountedPriceInCents: 0 },
          },
        })}
      />
    )

    const shipping = rowOf('cart.summary.shipping')
    expect(shipping?.querySelector('del')).toHaveTextContent(
      'common.originalPrice €5.00'
    )
    expect(shipping?.querySelector('ins')).toHaveTextContent(
      'common.reducedPrice €0.00'
    )
    // The price to pay reads as the main value, the struck one as secondary
    expect(shipping?.querySelector('del')).toHaveClass('text-gray-500')
    expect(shipping?.querySelector('ins')?.parentElement).toHaveClass(
      'text-gray-900'
    )
    expect(screen.queryByText('cart.summary.discount')).not.toBeInTheDocument()
  })

  it('shows a discount on the cart total after shipping, apart from the item discount', () => {
    render(
      <CartSummary
        cart={createCart({
          discountAmount: eur(1000 + 350),
          discountOnTotal: eur(350),
          shippingInfo: {
            shippingMethodId: 'express',
            shippingMethodName: 'Express',
            price: eur(500),
          },
          grandTotal: eur(3150),
        })}
      />
    )

    expect(rowOf('cart.summary.discount')).toHaveTextContent('-€10.00')
    expect(rowOf('cart.summary.orderDiscount')).toHaveTextContent('-€3.50')
    const labels = screen
      .getAllByText(
        /^cart\.summary\.(subtotal|discount|shipping|orderDiscount)$/
      )
      .map((label) => label.textContent)
    expect(labels).toEqual([
      'cart.summary.subtotal',
      'cart.summary.discount',
      'cart.summary.shipping',
      'cart.summary.orderDiscount',
    ])
  })

  it('names each discount with its amount under the row it reduces, and none without a name', async () => {
    const { container } = render(
      <CartSummary
        cart={createCart({
          discountAmount: eur(1000 + 200 + 350),
          discountOnTotal: eur(350),
          discounts: [
            { id: '1', name: 'Summer', target: 'items', amount: eur(600) },
            { id: '2', name: 'Newsletter', target: 'items', amount: eur(300) },
            { id: '3', target: 'items', amount: eur(100) },
            { id: '4', name: 'Cheaper', target: 'shipping', amount: eur(200) },
            { id: '5', target: 'total', amount: eur(350) },
          ],
          shippingInfo: {
            shippingMethodId: 'express',
            shippingMethodName: 'Express',
            price: { ...eur(500), discountedPriceInCents: 300 },
          },
        })}
      />
    )

    const under = (label: string) => {
      const list = rowOf(label)?.nextElementSibling as HTMLElement
      return within(list)
        .queryAllByRole('listitem')
        .map((item) => item.textContent)
    }
    expect(under('cart.summary.discount')).toEqual([
      'Summer-€6.00',
      'Newsletter-€3.00',
    ])
    expect(under('cart.summary.shipping')).toEqual(['Cheaper-€2.00'])
    // The unnamed one stays in its row's amount
    expect(rowOf('cart.summary.orderDiscount')).toHaveTextContent('-€3.50')
    expect(
      screen.getAllByRole('list').map((list) => list.getAttribute('aria-label'))
    ).toEqual(['cart.summary.discount', 'cart.summary.shipping'])
    await expectNoAxeViolations(container)
  })

  it('hides the discount row without a discount', () => {
    render(<CartSummary cart={createCart()} />)

    expect(screen.queryByText('cart.summary.discount')).not.toBeInTheDocument()
  })

  it('hides the discount row when the discount is 0', () => {
    render(<CartSummary cart={createCart({ discountAmount: eur(0) })} />)

    expect(screen.queryByText('cart.summary.discount')).not.toBeInTheDocument()
  })

  it("shows the cart's tax, in its currency, after the order discount", () => {
    render(
      <CartSummary
        cart={createCart({
          tax: eur(479),
          discountAmount: eur(350),
          discountOnTotal: eur(350),
        })}
      />
    )

    const tax = screen.getByText('cart.summary.includedTax')
    expect(tax.parentElement).toHaveTextContent('€4.79')
    expect(screen.getByText('cart.summary.orderDiscount')).toAppearBefore(tax)
  })

  it('shows a tax of 0', () => {
    render(<CartSummary cart={createCart({ tax: eur(0) })} />)

    expect(rowOf('cart.summary.includedTax')).toHaveTextContent('€0.00')
  })

  it('hides the tax row without a tax', () => {
    render(<CartSummary cart={createCart()} />)

    expect(
      screen.queryByText('cart.summary.includedTax')
    ).not.toBeInTheDocument()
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

  it('hands the cart, with its version, to the promo code section', () => {
    const cart = createCart({ version: 5 })
    render(<CartSummary cart={cart} />)

    const props = mockPromoCodeSection.mock.lastCall?.[0]
    expect(props.cart).toBe(cart)
    expect(props.cart.version).toBe(5)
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
