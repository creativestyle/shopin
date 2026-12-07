import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { CartService } from '..'

function createService() {
  return new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { setContext: mock.fn(), warn: mock.fn() } as never,
    { getOwner: async () => undefined } as never
  )
}

describe('mock CartService totals', () => {
  it('keeps shipping and the discount in the total across cart changes', async () => {
    const service = createService()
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
    const service = createService()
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
