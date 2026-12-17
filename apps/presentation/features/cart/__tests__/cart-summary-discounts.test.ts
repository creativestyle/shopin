import { summaryDiscounts } from '../cart-summary-discounts'

const eur = (regularPriceInCents: number) => ({
  regularPriceInCents,
  currency: 'EUR',
  fractionDigits: 2,
})

const shipping = (price: number, discountedPriceInCents?: number) => ({
  shippingMethodId: 'standard',
  shippingMethodName: 'Standard',
  price: { ...eur(price), discountedPriceInCents },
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

  it('never shows a negative item discount when the split exceeds the total', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(100),
        discountOnTotal: eur(300),
        shippingInfo: shipping(500),
      })
    ).toEqual({ items: 0, onTotal: 300, shipping: { price: 500 } })
  })

  it('never shows a negative item discount when the shipping saving exceeds the total', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(100),
        shippingInfo: shipping(500, 0),
      })
    ).toEqual({
      items: 0,
      onTotal: 0,
      shipping: { price: 0, originalPrice: 500 },
    })
  })

  it('ignores a negative discount on the total, without adding it to the items', () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(100),
        discountOnTotal: eur(-50),
      })
    ).toEqual({ items: 100, onTotal: 0, shipping: undefined })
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

  it("adds each address's shipping of a split cart once, its saving on the shipping row", () => {
    expect(
      summaryDiscounts({
        discountAmount: eur(1300),
        shippingSplit: [
          {
            key: 'home',
            address: {},
            lines: [],
            shippingInfo: shipping(500, 200),
          },
          { key: 'gift', address: {}, lines: [], shippingInfo: shipping(300) },
        ],
      })
    ).toEqual({
      // 1300 discount less the 300 off home's shipping
      items: 1000,
      onTotal: 0,
      shipping: { price: 500, originalPrice: 800 },
    })
  })
})
