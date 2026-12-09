import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  isInStoreAssortment,
  type StoreProductSelection,
} from '@core/contracts/product/store-assortment'

const inclusion = (
  active: boolean,
  products: StoreProductSelection['products']
): StoreProductSelection => ({ mode: 'Individual', active, products })

const exclusion = (
  active: boolean,
  products: StoreProductSelection['products']
): StoreProductSelection => ({ mode: 'IndividualExclusion', active, products })

describe('isInStoreAssortment', () => {
  it('sells the whole catalog in a store without selections', () => {
    assert.equal(isInStoreAssortment([], 'any'), true)
    assert.equal(isInStoreAssortment([], 'any', '3'), true)
  })

  it('sells only the products of active inclusion selections', () => {
    const selections = [inclusion(true, { a: {} }), inclusion(false, { b: {} })]
    assert.equal(isInStoreAssortment(selections, 'a'), true)
    assert.equal(isInStoreAssortment(selections, 'b'), false)
    assert.equal(isInStoreAssortment(selections, 'c'), false)
  })

  it('sells the products of every active inclusion selection', () => {
    const selections = [inclusion(true, { a: {} }), inclusion(true, { b: {} })]
    assert.equal(isInStoreAssortment(selections, 'a'), true)
    assert.equal(isInStoreAssortment(selections, 'b'), true)
  })

  it('sells nothing when all inclusion selections are inactive', () => {
    const selections = [inclusion(false, { a: {} }), inclusion(false, {})]
    assert.equal(isInStoreAssortment(selections, 'a'), false)
    assert.equal(isInStoreAssortment(selections, 'b'), false)
  })

  it('hides the products of active exclusion selections', () => {
    const selections = [exclusion(true, { a: {} })]
    assert.equal(isInStoreAssortment(selections, 'a'), false)
    assert.equal(isInStoreAssortment(selections, 'b'), true)
  })

  it('sells the whole catalog when all exclusion selections are inactive', () => {
    const selections = [exclusion(false, { a: {} }), exclusion(false, {})]
    assert.equal(isInStoreAssortment(selections, 'a'), true)
    assert.equal(isInStoreAssortment(selections, 'b'), true)
  })

  it('hides an included product an active exclusion selection lists', () => {
    const selections = [
      inclusion(true, { a: {}, b: {} }),
      exclusion(true, { b: {} }),
    ]
    assert.equal(isInStoreAssortment(selections, 'a'), true)
    assert.equal(isInStoreAssortment(selections, 'b'), false)
  })

  it('ignores an inactive inclusion selection once an exclusion selection is active', () => {
    const selections = [inclusion(false, { a: {} }), exclusion(true, { b: {} })]
    assert.equal(isInStoreAssortment(selections, 'a'), true)
    assert.equal(isInStoreAssortment(selections, 'b'), false)
    assert.equal(isInStoreAssortment(selections, 'c'), true)
  })

  it('ignores an inactive exclusion selection beside an active inclusion selection', () => {
    const selections = [
      inclusion(true, { a: {}, b: {} }),
      exclusion(false, { b: {} }),
    ]
    assert.equal(isInStoreAssortment(selections, 'b'), true)
    assert.equal(isInStoreAssortment(selections, 'c'), false)
  })

  it('sells nothing when every selection is inactive and one is an inclusion', () => {
    const selections = [
      inclusion(false, { a: {} }),
      exclusion(false, { b: {} }),
    ]
    assert.equal(isInStoreAssortment(selections, 'a'), false)
    assert.equal(isInStoreAssortment(selections, 'c'), false)
  })

  it('does not take a key inherited from Object for a product', () => {
    assert.equal(isInStoreAssortment([inclusion(true, {})], 'toString'), false)
  })

  describe('variants', () => {
    it('an exclusion with variants hides only those variants, not the product', () => {
      const selections = [exclusion(true, { a: { variantExclusion: ['2'] } })]
      assert.equal(isInStoreAssortment(selections, 'a'), true)
      assert.equal(isInStoreAssortment(selections, 'a', '1'), true)
      assert.equal(isInStoreAssortment(selections, 'a', '2'), false)
    })

    it('an inactive variant exclusion hides nothing', () => {
      const selections = [exclusion(false, { a: { variantExclusion: ['2'] } })]
      assert.equal(isInStoreAssortment(selections, 'a', '2'), true)
    })

    it('includeOnly sells only the listed variants', () => {
      const selections = [
        inclusion(true, {
          a: { variantSelection: { type: 'includeOnly', variants: ['1'] } },
        }),
      ]
      assert.equal(isInStoreAssortment(selections, 'a'), true)
      assert.equal(isInStoreAssortment(selections, 'a', '1'), true)
      assert.equal(isInStoreAssortment(selections, 'a', '2'), false)
    })

    it('includeOnly without variants sells nothing of the product', () => {
      const selections = [
        inclusion(true, {
          a: { variantSelection: { type: 'includeOnly', variants: [] } },
        }),
      ]
      assert.equal(isInStoreAssortment(selections, 'a'), false)
    })

    it('includeAllExcept sells all but the listed variants', () => {
      const selections = [
        inclusion(true, {
          a: {
            variantSelection: { type: 'includeAllExcept', variants: ['2'] },
          },
        }),
      ]
      assert.equal(isInStoreAssortment(selections, 'a'), true)
      assert.equal(isInStoreAssortment(selections, 'a', '1'), true)
      assert.equal(isInStoreAssortment(selections, 'a', '2'), false)
    })

    it('a variant one active inclusion selection leaves out another can include', () => {
      const selections = [
        inclusion(true, {
          a: { variantSelection: { type: 'includeOnly', variants: ['1'] } },
        }),
        inclusion(true, { a: {} }),
      ]
      assert.equal(isInStoreAssortment(selections, 'a', '2'), true)
    })
  })
})
