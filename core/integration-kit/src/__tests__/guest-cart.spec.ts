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

  it('adds a product the guest cart holds in two lines once, at their sum', () => {
    assert.deepEqual(mergeGuestCart([], [line('shirt', 1), line('shirt', 2)]), {
      add: [line('shirt', 3)],
      raise: [],
    })
  })

  it('compares the sum of a product the guest cart holds in two lines with what the account holds', () => {
    const held = line('shirt', 1)
    assert.deepEqual(
      mergeGuestCart([held], [line('shirt', 3), line('shirt', 2)]),
      { add: [], raise: [{ line: held, quantity: 5 }] }
    )
  })

  it("counts a product the account cart holds in two lines at their sum, raising its first line by what's missing", () => {
    const first = line('shirt', 1)
    const second = line('shirt', 2)
    assert.deepEqual(mergeGuestCart([first, second], [line('shirt', 3)]), {
      add: [],
      raise: [],
    })
    assert.deepEqual(mergeGuestCart([first, second], [line('shirt', 5)]), {
      add: [],
      raise: [{ line: first, quantity: 3 }],
    })
  })
})
