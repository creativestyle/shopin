import type { LineItemResponse } from '@core/contracts/cart/cart'
import { calculateItemPrices, getUnitPrice } from '../line-item-prices'

function createItem(
  price: Partial<LineItemResponse['price']>
): LineItemResponse {
  return {
    id: 'line-1',
    productId: 'product-1',
    name: 'Shirt',
    quantity: 2,
    price: { regularPriceInCents: 2000, currency: 'EUR', ...price },
  }
}

function item(price: LineItemResponse['price'], quantity = 2) {
  return { price, quantity } as LineItemResponse
}

describe('calculateItemPrices', () => {
  it('uses the discounted price and keeps the original for display', () => {
    expect(
      calculateItemPrices(
        item({
          regularPriceInCents: 1000,
          discountedPriceInCents: 800,
          currency: 'EUR',
        })
      )
    ).toEqual({ totalPrice: 1600, originalPrice: 2000 })
  })

  it('treats a discount to 0 as a discount', () => {
    expect(
      calculateItemPrices(
        item({
          regularPriceInCents: 1000,
          discountedPriceInCents: 0,
          currency: 'EUR',
        })
      )
    ).toEqual({ totalPrice: 0, originalPrice: 2000 })
  })

  it('shows a free item at 0 without an original price', () => {
    expect(
      calculateItemPrices(item({ regularPriceInCents: 0, currency: 'EUR' }))
    ).toEqual({ totalPrice: 0, originalPrice: undefined })
  })
})

describe('getUnitPrice', () => {
  it('returns the regular price when there is no discount', () => {
    expect(getUnitPrice(createItem({}))).toBe(2000)
  })

  it('returns the discounted price when present', () => {
    expect(getUnitPrice(createItem({ discountedPriceInCents: 1500 }))).toBe(
      1500
    )
  })

  it('returns a discounted price of 0 instead of the regular price', () => {
    expect(getUnitPrice(createItem({ discountedPriceInCents: 0 }))).toBe(0)
  })
})
