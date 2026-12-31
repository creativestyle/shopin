import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applicableTiers, PriceTierSchema, tierFor } from './basic-price'

const from5 = { minimumQuantity: 5, unitPriceInCents: 1800 }
const from10 = { minimumQuantity: 10, unitPriceInCents: 1650 }

describe('applicableTiers', () => {
  it('lists the tiers by ascending minimum quantity and leaves the given list as it was', () => {
    const given = [from10, from5]

    assert.deepEqual(applicableTiers(given, false), [from5, from10])
    assert.deepEqual(given, [from10, from5])
  })

  it('lists none under a product discount', () => {
    assert.deepEqual(applicableTiers([from5, from10], true), [])
  })

  it('lists none for a price without tiers', () => {
    assert.deepEqual(applicableTiers(undefined, false), [])
  })
})

describe('tierFor', () => {
  for (const [quantity, tier] of [
    [1, undefined],
    [4, undefined],
    [5, from5],
    [9, from5],
    [10, from10],
    [99, from10],
  ] as const) {
    it(`picks ${tier ? `the tier from ${tier.minimumQuantity}` : 'no tier'} for ${quantity}`, () => {
      assert.deepEqual(tierFor([from5, from10], quantity), tier)
    })
  }
})

describe('PriceTierSchema', () => {
  it('refuses a minimum below 2, which would be the price itself', () => {
    assert.equal(
      PriceTierSchema.safeParse({ ...from5, minimumQuantity: 1 }).success,
      false
    )
    assert.equal(PriceTierSchema.safeParse(from5).success, true)
  })
})
