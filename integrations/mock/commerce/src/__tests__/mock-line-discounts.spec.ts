import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { CartResponse } from '@core/contracts/cart/cart'
import { createCartService } from './create-cart-service'

const totalsOf = (cart: CartResponse) =>
  cart.lineItems.map(({ total }) => [
    total.regularPriceInCents,
    total.discountedPriceInCents,
  ])
const discountsOf = (cart: CartResponse) =>
  (cart.discounts ?? []).map(({ name, target, amount }) => [
    name,
    target,
    amount.regularPriceInCents,
  ])

/** A cart with a line per quantity, each item at 10.00. */
async function cartWithLines(...quantities: number[]) {
  const service = createCartService()
  const { id } = await service.createCart()
  for (const [i, quantity] of quantities.entries()) {
    await service.addToCart(id, `p-${i}`, undefined, quantity)
  }
  return { service, id }
}

describe('mock CartService line totals', () => {
  it('spreads a discount over the lines without losing a cent', async () => {
    const { service, id } = await cartWithLines(1, 1, 1)

    const cart = await service.addDiscountCode(id, 'SAVE10')

    assert.deepEqual(totalsOf(cart), [
      [1000, 667],
      [1000, 666],
      [1000, 667],
    ])
  })

  it('has no reduced total on a line without a discount, and follows its quantity', async () => {
    const { service, id } = await cartWithLines(1)
    const cart = await service.getCart(id)

    const updated = await service.updateCartItem(id, cart.lineItems[0]!.id, 3)

    assert.deepEqual(totalsOf(cart), [[1000, undefined]])
    assert.deepEqual(totalsOf(updated), [[3000, undefined]])
  })

  it('takes a line to 0, never below', async () => {
    const { service, id } = await cartWithLines(1)
    await service.addDiscountCode(id, 'SAVE5')

    const cart = await service.addDiscountCode(id, 'SAVE10')

    assert.deepEqual(totalsOf(cart), [[1000, 0]])
    // The second code gives only what the first one left
    assert.deepEqual(discountsOf(cart), [
      ['Newsletter thank-you', 'items', 500],
      ['Summer sale', 'items', 500],
    ])
  })

  it('leaves the lines alone for a discount off shipping or the total, and names each', async () => {
    const { service, id } = await cartWithLines(2)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })
    await service.addDiscountCode(id, 'ORDER5')

    const cart = await service.addDiscountCode(id, 'SHIP2')

    assert.deepEqual(totalsOf(cart), [[2000, undefined]])
    assert.deepEqual(discountsOf(cart), [
      ['Cheaper shipping', 'shipping', 200],
      ['Welcome offer', 'total', 500],
    ])
  })

  it('names no discount that takes nothing off or stopped applying', async () => {
    const { service, id } = await cartWithLines(10)
    const unshipped = await service.addDiscountCode(id, 'SHIP2')
    const applied = await service.addDiscountCode(id, 'OVER100')

    const cart = await service.updateCartItem(id, applied.lineItems[0]!.id, 9)

    assert.equal(unshipped.discounts, undefined)
    assert.deepEqual(discountsOf(applied), [
      ['Large basket bonus', 'items', 1000],
    ])
    assert.equal(cart.discounts, undefined)
    assert.deepEqual(totalsOf(cart), [[9000, undefined]])
  })
})
