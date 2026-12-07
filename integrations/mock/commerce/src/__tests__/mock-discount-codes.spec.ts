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

    expect(cart.discountCodes).toEqual([
      { id: 'mock-discount-SAVE10', code: 'SAVE10', applied: true },
    ])
  })

  it.each([
    ['EXPIRED', 'expired'],
    ['NOTYET', 'notApplicable'],
  ])(
    'refuses %s with the %s reason and leaves the cart as is',
    async (code, reason) => {
      const service = createCartService()
      const id = await cartWithItem(service)

      await expect(service.addDiscountCode(id, code)).rejects.toMatchObject({
        name: 'DiscountCodeError',
        reason,
      })
      const cart = await service.getCart(id)
      expect(cart.discountCodes).toBeUndefined()
      expect(cart.grandTotal.regularPriceInCents).toBe(2000)
    }
  )

  it('refuses a code already on the cart, whatever its case', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.addDiscountCode(id, 'SAVE10')

    await expect(service.addDiscountCode(id, 'save10')).rejects.toMatchObject({
      name: 'DiscountCodeError',
      reason: 'alreadyApplied',
    })
  })
})
