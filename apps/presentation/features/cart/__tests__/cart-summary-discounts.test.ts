import { summaryDiscounts } from '../cart-summary-discounts'

const eur = (regularPriceInCents: number) => ({
  regularPriceInCents,
  currency: 'EUR',
  fractionDigits: 2,
})

const shipping = (price: number, discountedPrice?: number) => ({
  shippingMethodId: 'standard',
  shippingMethodName: 'Standard',
  price: eur(price),
  discountedPrice:
    discountedPrice === undefined ? undefined : eur(discountedPrice),
})

describe('summaryDiscounts', () => {
  it('puts a discount without a split on the items', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(1000),
        shippingInfo: shipping(500),
      })
    ).toEqual({ items: 1000, onTotal: 0, shipping: { price: 500 } })
  })

  it('moves a shipping saving onto the shipping row', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(500),
        shippingInfo: shipping(500, 0),
      })
    ).toEqual({
      items: 0,
      onTotal: 0,
      shipping: { price: 0, originalPrice: 500 },
    })
  })

  it('keeps a discount on the cart total apart from the items', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(2741),
        discountOnTotal: eur(2741),
        shippingInfo: shipping(5000),
      })
    ).toEqual({ items: 0, onTotal: 2741, shipping: { price: 5000 } })
  })

  it('splits a discount on items, shipping and the total at once', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(1000 + 200 + 300),
        discountOnTotal: eur(300),
        shippingInfo: shipping(500, 300),
      })
    ).toEqual({
      items: 1000,
      onTotal: 300,
      shipping: { price: 300, originalPrice: 500 },
    })
  })

  it('shows no shipping until a method is chosen', () => {
    expect(summaryDiscounts({}).shipping).toBeUndefined()
  })

  it('treats a discounted price no lower than the price as no shipping saving', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(1000),
        shippingInfo: shipping(500, 500),
      })
    ).toEqual({ items: 1000, onTotal: 0, shipping: { price: 500 } })
  })
})
