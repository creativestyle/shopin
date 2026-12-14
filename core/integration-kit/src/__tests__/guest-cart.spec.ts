import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mergeGuestCart } from '../guest-cart'

const line = (productId: string, quantity: number, variantId?: string) => ({
  productId,
  variantId,
  quantity,
})

describe('mergeGuestCart', () => {
  it('adds the guest lines the account cart does not hold', () => {
    const shirt = line('shirt', 2, '1')
    assert.deepEqual(mergeGuestCart([line('cap', 1)], [shirt]), {
      add: [shirt],
      raise: [],
    })
  })

  it('keeps the higher quantity of a line both carts hold, never the sum', () => {
    const held = line('shirt', 1, '1')
    assert.deepEqual(mergeGuestCart([held], [line('shirt', 3, '1')]), {
      add: [],
      raise: [{ line: held, quantity: 3 }],
    })
    assert.deepEqual(mergeGuestCart([line('shirt', 3, '1')], [held]), {
      add: [],
      raise: [],
    })
  })

  it('tells another variant of the same product apart', () => {
    const blue = line('shirt', 1, '2')
    assert.deepEqual(mergeGuestCart([line('shirt', 1, '1')], [blue]), {
      add: [blue],
      raise: [],
    })
  })

  it('adds a line the guest cart holds twice once, at its higher quantity', () => {
    const more = line('shirt', 2)
    assert.deepEqual(mergeGuestCart([], [line('shirt', 1), more]), {
      add: [more],
      raise: [],
    })
  })
})
