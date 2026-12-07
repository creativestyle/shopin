import { createCartService } from './create-cart-service'

describe('mock CartService totals', () => {
  it('keeps shipping and the discount in the total across cart changes', async () => {
    const service = createCartService()
    const { id } = await service.createCart()

    const withItem = await service.addToCart(id, 'p-1', undefined, 2)
    expect(withItem.grandTotal.regularPriceInCents).toBe(2000)
    const lineItemId = withItem.lineItems[0]?.id ?? ''

    const shipped = await service.setShippingMethod(id, {
      shippingMethodId: 'express',
    })
    expect(shipped.grandTotal.regularPriceInCents).toBe(2300)

    const updated = await service.updateCartItem(id, lineItemId, 3)
    expect(updated.grandTotal.regularPriceInCents).toBe(3300)

    const discounted = await service.addDiscountCode(id, 'SAVE10')
    expect(discounted.grandTotal.regularPriceInCents).toBe(2300)

    const removedItem = await service.updateCartItem(id, lineItemId, 1)
    expect(removedItem.grandTotal.regularPriceInCents).toBe(300)

    const undiscounted = await service.removeDiscountCode(
      id,
      'mock-discount-SAVE10'
    )
    expect(undiscounted.grandTotal.regularPriceInCents).toBe(1300)
  })
})

describe('mock CartService discount codes held together', () => {
  it('sums the discounts of the codes on the cart, and keeps the other when one is removed', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    await service.addToCart(id, 'p-1', undefined, 3)

    await service.addDiscountCode(id, 'SAVE10')
    const both = await service.addDiscountCode(id, 'SAVE5')
    expect(both.discountAmount?.regularPriceInCents).toBe(1500)
    expect(both.grandTotal.regularPriceInCents).toBe(1500)

    const one = await service.removeDiscountCode(id, 'mock-discount-SAVE10')
    expect(one.discountAmount?.regularPriceInCents).toBe(500)
    expect(one.grandTotal.regularPriceInCents).toBe(2500)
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
    expect(updated.discountCodes).toEqual([
      { id: 'mock-discount-SAVE10', code: 'SAVE10', applied: true },
    ])
    expect(updated.discountAmount?.regularPriceInCents).toBe(1000)
    expect(updated.grandTotal.regularPriceInCents).toBe(3000)

    const removed = await service.removeCartItem(id, second ?? '')
    expect(removed.discountCodes).toHaveLength(1)
    expect(removed.discountAmount?.regularPriceInCents).toBe(1000)
    expect(removed.subtotal.regularPriceInCents).toBe(3000)
    expect(removed.grandTotal.regularPriceInCents).toBe(2000)
  })

  it('never takes the grand total below zero', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    const withItem = await service.addToCart(id, 'p-1', undefined, 1)
    await service.addDiscountCode(id, 'SAVE10')

    const both = await service.addDiscountCode(id, 'SAVE5')
    expect(both.grandTotal.regularPriceInCents).toBe(0)

    const empty = await service.removeCartItem(
      id,
      withItem.lineItems[0]?.id ?? ''
    )
    expect(empty.grandTotal.regularPriceInCents).toBe(0)
  })

  it('drops the discount amount with the last code', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    await service.addToCart(id, 'p-1', undefined, 2)
    await service.addDiscountCode(id, 'SAVE10')

    const cart = await service.removeDiscountCode(id, 'mock-discount-SAVE10')

    expect(cart.discountCodes).toBeUndefined()
    expect(cart.discountAmount).toBeUndefined()
    expect(cart.grandTotal.regularPriceInCents).toBe(2000)
  })
})
