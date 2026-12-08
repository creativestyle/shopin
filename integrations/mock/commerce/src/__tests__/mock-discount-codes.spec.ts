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
  it('accepts a code in any case and with surrounding spaces', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)

    const cart = await service.addDiscountCode(id, '  save10 ')

    assert.deepEqual(cart.discountCodes, [
      { id: 'mock-discount-SAVE10', code: 'SAVE10', applied: true },
    ])
  })

  for (const [code, reason] of [
    ['EXPIRED', 'expired'],
    ['NOTYET', 'notApplicable'],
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

  it('refuses a code already on the cart, whatever its case', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.addDiscountCode(id, 'SAVE10')

    await assert.rejects(service.addDiscountCode(id, 'save10'), {
      name: 'DiscountCodeError',
      reason: 'alreadyApplied',
    })
  })
})
