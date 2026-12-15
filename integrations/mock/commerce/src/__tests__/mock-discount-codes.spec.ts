import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { CartService } from '../services'
import { createCartService } from './create-cart-service'

async function cartWithItem(service: CartService) {
  const { id } = await service.createCart()
  await service.addToCart(id, 'p-1', undefined, 2)
  return id
}

describe('mock CartService discount codes', () => {
  for (const [code, reason] of [
    ['NOPE', 'invalid'],
    ['constructor', 'invalid'],
    ['INACTIVE', 'inactive'],
    ['EXPIRED', 'outOfPeriod'],
    ['NOTYET', 'outOfPeriod'],
    ['USEDUP', 'usedUp'],
    ['OVER100', 'notApplicable'],
  ]) {
    it(`refuses ${code} with the ${reason} reason and leaves the cart as is`, async () => {
      const service = createCartService()
      const id = await cartWithItem(service)

      await assert.rejects(service.addDiscountCode(id, code), {
        name: 'DiscountCodeError',
        reason,
      })
      const cart = await service.getCart(id)
      assert.equal(cart.discountCodes, undefined)
      assert.equal(cart.grandTotal.regularPriceInCents, 2000)
    })
  }

  it('refuses a code already on the cart', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.addDiscountCode(id, 'SAVE10')

    await assert.rejects(service.addDiscountCode(id, 'SAVE10'), {
      name: 'DiscountCodeError',
      reason: 'alreadyApplied',
    })
  })

  it('keeps OVER100 on the cart with its reason once the items drop below 100.00', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    const { lineItems } = await service.addToCart(id, 'p-1', undefined, 10)
    const applied = await service.addDiscountCode(id, 'OVER100')
    assert.equal(applied.grandTotal.regularPriceInCents, 9000)

    const cart = await service.updateCartItem(id, lineItems[0].id, 9)

    assert.deepEqual(cart.discountCodes, [
      {
        id: 'mock-discount-OVER100',
        code: 'OVER100',
        applied: false,
        reason: 'notApplicable',
      },
    ])
    assert.equal(cart.discountAmount, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 9000)
  })
})
