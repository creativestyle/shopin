import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCartService } from './create-cart-service'

describe('mock CartService totals', () => {
  it('keeps shipping and the discount in the total across cart changes', async () => {
    const service = createCartService()
    const { id } = await service.createCart()

    const withItem = await service.addToCart(id, 'p-1', undefined, 2)
    assert.equal(withItem.grandTotal.regularPriceInCents, 2000)
    const lineItemId = withItem.lineItems[0]?.id ?? ''

    const shipped = await service.setShippingMethod(id, {
      shippingMethodId: 'express',
    })
    assert.equal(shipped.grandTotal.regularPriceInCents, 2300)

    const updated = await service.updateCartItem(id, lineItemId, 3)
    assert.equal(updated.grandTotal.regularPriceInCents, 3300)

    const discounted = await service.addDiscountCode(id, 'SAVE10')
    assert.equal(discounted.grandTotal.regularPriceInCents, 2300)

    const removedItem = await service.updateCartItem(id, lineItemId, 1)
    assert.equal(removedItem.grandTotal.regularPriceInCents, 300)

    const undiscounted = await service.removeDiscountCode(
      id,
      'mock-discount-SAVE10'
    )
    assert.equal(undiscounted.grandTotal.regularPriceInCents, 1300)
  })
})

describe('mock CartService discount codes held together', () => {
  it('sums the discounts of the codes on the cart, and keeps the other when one is removed', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    await service.addToCart(id, 'p-1', undefined, 3)

    await service.addDiscountCode(id, 'SAVE10')
    const both = await service.addDiscountCode(id, 'SAVE5')
    assert.equal(both.discountAmount?.regularPriceInCents, 1500)
    assert.equal(both.grandTotal.regularPriceInCents, 1500)

    const one = await service.removeDiscountCode(id, 'mock-discount-SAVE10')
    assert.equal(one.discountAmount?.regularPriceInCents, 500)
    assert.equal(one.grandTotal.regularPriceInCents, 2500)
  })
})

describe('mock CartService discount across line edits', () => {
  it('keeps the code and its discount through a quantity change and a line removal', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    await service.addToCart(id, 'p-1', undefined, 2)
    const withTwoLines = await service.addToCart(id, 'p-2', undefined, 1)
    const [first, second] = withTwoLines.lineItems.map(({ id }) => id)
    await service.addDiscountCode(id, 'SAVE10')

    const updated = await service.updateCartItem(id, first ?? '', 3)
    assert.deepEqual(updated.discountCodes, [
      { id: 'mock-discount-SAVE10', code: 'SAVE10', applied: true },
    ])
    assert.equal(updated.discountAmount?.regularPriceInCents, 1000)
    assert.equal(updated.grandTotal.regularPriceInCents, 3000)

    const removed = await service.removeCartItem(id, second ?? '')
    assert.equal(removed.discountCodes?.length, 1)
    assert.equal(removed.discountAmount?.regularPriceInCents, 1000)
    assert.equal(removed.subtotal.regularPriceInCents, 3000)
    assert.equal(removed.grandTotal.regularPriceInCents, 2000)
  })

  it('shows the discount up to the subtotal, never the grand total below zero', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    const withItem = await service.addToCart(id, 'p-1', undefined, 1)
    await service.addDiscountCode(id, 'SAVE10')

    const both = await service.addDiscountCode(id, 'SAVE5')
    assert.equal(both.discountAmount?.regularPriceInCents, 1000)
    assert.equal(both.grandTotal.regularPriceInCents, 0)

    const empty = await service.removeCartItem(
      id,
      withItem.lineItems[0]?.id ?? ''
    )
    assert.equal(empty.grandTotal.regularPriceInCents, 0)
  })

  it('drops the discount amount with the last code', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    await service.addToCart(id, 'p-1', undefined, 2)
    await service.addDiscountCode(id, 'SAVE10')

    const cart = await service.removeDiscountCode(id, 'mock-discount-SAVE10')

    assert.equal(cart.discountCodes, undefined)
    assert.equal(cart.discountAmount, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000)
  })
})
