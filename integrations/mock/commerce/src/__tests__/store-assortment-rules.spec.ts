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
    expect(isInStoreAssortment([], 'any')).toBe(true)
    expect(isInStoreAssortment([], 'any', '3')).toBe(true)
  })

  it('sells only the products of active inclusion selections', () => {
    const selections = [inclusion(true, { a: {} }), inclusion(false, { b: {} })]
    expect(isInStoreAssortment(selections, 'a')).toBe(true)
    expect(isInStoreAssortment(selections, 'b')).toBe(false)
    expect(isInStoreAssortment(selections, 'c')).toBe(false)
  })

  it('sells the products of every active inclusion selection', () => {
    const selections = [inclusion(true, { a: {} }), inclusion(true, { b: {} })]
    expect(isInStoreAssortment(selections, 'a')).toBe(true)
    expect(isInStoreAssortment(selections, 'b')).toBe(true)
  })

  it('sells nothing when all inclusion selections are inactive', () => {
    const selections = [inclusion(false, { a: {} }), inclusion(false, {})]
    expect(isInStoreAssortment(selections, 'a')).toBe(false)
    expect(isInStoreAssortment(selections, 'b')).toBe(false)
  })

  it('hides the products of active exclusion selections', () => {
    const selections = [exclusion(true, { a: {} })]
    expect(isInStoreAssortment(selections, 'a')).toBe(false)
    expect(isInStoreAssortment(selections, 'b')).toBe(true)
  })

  it('sells the whole catalog when all exclusion selections are inactive', () => {
    const selections = [exclusion(false, { a: {} }), exclusion(false, {})]
    expect(isInStoreAssortment(selections, 'a')).toBe(true)
    expect(isInStoreAssortment(selections, 'b')).toBe(true)
  })

  it('hides an included product an active exclusion selection lists', () => {
    const selections = [
      inclusion(true, { a: {}, b: {} }),
      exclusion(true, { b: {} }),
    ]
    expect(isInStoreAssortment(selections, 'a')).toBe(true)
    expect(isInStoreAssortment(selections, 'b')).toBe(false)
  })

  it('ignores an inactive inclusion selection once an exclusion selection is active', () => {
    const selections = [inclusion(false, { a: {} }), exclusion(true, { b: {} })]
    expect(isInStoreAssortment(selections, 'a')).toBe(true)
    expect(isInStoreAssortment(selections, 'b')).toBe(false)
    expect(isInStoreAssortment(selections, 'c')).toBe(true)
  })

  it('ignores an inactive exclusion selection beside an active inclusion selection', () => {
    const selections = [
      inclusion(true, { a: {}, b: {} }),
      exclusion(false, { b: {} }),
    ]
    expect(isInStoreAssortment(selections, 'b')).toBe(true)
    expect(isInStoreAssortment(selections, 'c')).toBe(false)
  })

  it('sells nothing when every selection is inactive and one is an inclusion', () => {
    const selections = [
      inclusion(false, { a: {} }),
      exclusion(false, { b: {} }),
    ]
    expect(isInStoreAssortment(selections, 'a')).toBe(false)
    expect(isInStoreAssortment(selections, 'c')).toBe(false)
  })

  it('does not take a key inherited from Object for a product', () => {
    expect(isInStoreAssortment([inclusion(true, {})], 'toString')).toBe(false)
  })

  describe('variants', () => {
    it('an exclusion with variants hides only those variants, not the product', () => {
      const selections = [exclusion(true, { a: { variantExclusion: ['2'] } })]
      expect(isInStoreAssortment(selections, 'a')).toBe(true)
      expect(isInStoreAssortment(selections, 'a', '1')).toBe(true)
      expect(isInStoreAssortment(selections, 'a', '2')).toBe(false)
    })

    it('an inactive variant exclusion hides nothing', () => {
      const selections = [exclusion(false, { a: { variantExclusion: ['2'] } })]
      expect(isInStoreAssortment(selections, 'a', '2')).toBe(true)
    })

    it('includeOnly sells only the listed variants', () => {
      const selections = [
        inclusion(true, {
          a: { variantSelection: { type: 'includeOnly', variants: ['1'] } },
        }),
      ]
      expect(isInStoreAssortment(selections, 'a')).toBe(true)
      expect(isInStoreAssortment(selections, 'a', '1')).toBe(true)
      expect(isInStoreAssortment(selections, 'a', '2')).toBe(false)
    })

    it('includeOnly without variants sells nothing of the product', () => {
      const selections = [
        inclusion(true, {
          a: { variantSelection: { type: 'includeOnly', variants: [] } },
        }),
      ]
      expect(isInStoreAssortment(selections, 'a')).toBe(false)
    })

    it('includeAllExcept sells all but the listed variants', () => {
      const selections = [
        inclusion(true, {
          a: {
            variantSelection: { type: 'includeAllExcept', variants: ['2'] },
          },
        }),
      ]
      expect(isInStoreAssortment(selections, 'a')).toBe(true)
      expect(isInStoreAssortment(selections, 'a', '1')).toBe(true)
      expect(isInStoreAssortment(selections, 'a', '2')).toBe(false)
    })

    it('a variant one active inclusion selection leaves out another can include', () => {
      const selections = [
        inclusion(true, {
          a: { variantSelection: { type: 'includeOnly', variants: ['1'] } },
        }),
        inclusion(true, { a: {} }),
      ]
      expect(isInStoreAssortment(selections, 'a', '2')).toBe(true)
    })
  })
})
