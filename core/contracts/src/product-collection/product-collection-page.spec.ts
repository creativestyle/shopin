import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { orderPriceBounds } from './product-collection-page'

describe('orderPriceBounds', () => {
  it('swaps a minimum above the maximum, keeping the rest', () => {
    assert.deepEqual(
      orderPriceBounds({ priceMin: 5000, priceMax: 1200, page: 2 }),
      {
        priceMin: 1200,
        priceMax: 5000,
        page: 2,
      }
    )
  })

  it('keeps equal, ordered and one-sided bounds as they are', () => {
    for (const bounds of [
      { priceMin: 1200, priceMax: 1200 },
      { priceMin: 1200, priceMax: 5000 },
      { priceMin: 5000 },
      { priceMax: 1200 },
      {},
    ]) {
      assert.equal(orderPriceBounds(bounds), bounds)
    }
  })
})
