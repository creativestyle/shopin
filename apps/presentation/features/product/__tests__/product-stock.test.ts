import { getProductStock } from '../product-stock'

const variant = (id: string, availableQuantity?: number) => ({
  id,
  attributes: [],
  ...(availableQuantity !== undefined && { availableQuantity }),
})

describe('getProductStock', () => {
  it('reads a variant without a tracked stock as in stock', () => {
    expect(getProductStock({ variantId: '1', variants: [variant('1')] })).toBe(
      'inStock'
    )
  })

  it('reads the shown variant at 0 as out of stock while another has stock', () => {
    const product = {
      variantId: '2',
      variants: [variant('1', 1), variant('2', 0)],
    }

    expect(getProductStock(product)).toBe('variantOutOfStock')
    expect(getProductStock(product, '1')).toBe('inStock')
  })

  it('reads the product as out of stock when every variant is at 0, whichever is picked', () => {
    const product = {
      variantId: '1',
      variants: [variant('1', 0), variant('2', 0)],
    }

    expect(getProductStock(product)).toBe('outOfStock')
    expect(getProductStock(product, null)).toBe('outOfStock')
  })

  it('reads no pick as in stock while some variant can be bought', () => {
    expect(
      getProductStock(
        { variantId: '2', variants: [variant('1', 2), variant('2', 0)] },
        null
      )
    ).toBe('inStock')
  })

  it('reads a product without variants as in stock', () => {
    expect(getProductStock({ variantId: '1' })).toBe('inStock')
  })
})
