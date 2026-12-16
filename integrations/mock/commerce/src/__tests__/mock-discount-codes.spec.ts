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

  it('takes SHIP2 off shipping: the shipping price stays, the reduced one and the discount carry it', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })

    const cart = await service.addDiscountCode(id, 'SHIP2')

    assert.equal(cart.shippingInfo?.price.regularPriceInCents, 300)
    assert.equal(cart.shippingInfo?.discountedPrice?.regularPriceInCents, 100)
    assert.equal(cart.discountAmount?.regularPriceInCents, 200)
    assert.equal(cart.discountOnTotal, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000 + 100)
  })

  it('applies SHIP2 before a delivery method is chosen, and reduces shipping once one is', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)

    const unshipped = await service.addDiscountCode(id, 'SHIP2')
    assert.equal(unshipped.discountCodes?.[0]?.applied, true)
    assert.equal(unshipped.discountAmount, undefined)

    const shipped = await service.setShippingMethod(id, {
      shippingMethodId: 'express',
    })
    assert.equal(
      shipped.shippingInfo?.discountedPrice?.regularPriceInCents,
      100
    )
    assert.equal(shipped.grandTotal.regularPriceInCents, 2100)

    const removed = await service.removeDiscountCode(id, 'mock-discount-SHIP2')
    assert.equal(removed.shippingInfo?.discountedPrice, undefined)
    assert.equal(removed.grandTotal.regularPriceInCents, 2300)
  })

  it('takes ORDER5 off the cart total, apart from the item discount', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })

    const cart = await service.addDiscountCode(id, 'ORDER5')

    assert.equal(cart.discountOnTotal?.regularPriceInCents, 500)
    assert.equal(cart.discountAmount?.regularPriceInCents, 500)
    assert.equal(cart.shippingInfo?.discountedPrice, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000 + 300 - 500)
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
