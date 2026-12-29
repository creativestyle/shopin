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
    total: { regularPriceInCents: 4000, currency: 'EUR' },
  }
}

const EUR = { currency: 'EUR' }

describe('calculateItemPrices', () => {
  // Two units at 20.00 in every case: the platform's total counts, not the units
  it.each([
    [{ regularPriceInCents: 3900 }, 3900, undefined],
    [{ regularPriceInCents: 4000, discountedPriceInCents: 3500 }, 3500, 4000],
    [{ regularPriceInCents: 4000, discountedPriceInCents: 0 }, 0, 4000],
    [{ regularPriceInCents: 0 }, 0, undefined],
  ])('reads the line total %j', (total, totalPrice, originalPrice) => {
    const item = { ...createItem({}), total: { ...total, ...EUR } }

    expect(calculateItemPrices(item)).toEqual({ totalPrice, originalPrice })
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
