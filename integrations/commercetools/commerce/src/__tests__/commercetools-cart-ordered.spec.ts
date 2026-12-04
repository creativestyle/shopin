import { NotFoundException } from '@nestjs/common'
import { CartService } from '..'

function createService(cartState: string) {
  const cart = {
    id: 'cart-1',
    version: 3,
    cartState,
    lineItems: [],
    totalPrice: { centAmount: 1000, currencyCode: 'EUR' },
  }
  const client = {
    me: () => ({
      carts: () => ({
        withId: () => ({
          get: () => ({ execute: async () => ({ body: cart }) }),
        }),
      }),
    }),
  }
  return new CartService(
    { getClient: async () => client } as never,
    { getClient: jest.fn() } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
}

describe('CommercetoolsCartService.getCart for an ordered cart', () => {
  it('reports a cart already ordered as not found, so the shop starts a new one', async () => {
    await expect(
      createService('Ordered').getCart('cart-1', { withInventory: false })
    ).rejects.toBeInstanceOf(NotFoundException)
  })

  it('still reads an active cart', async () => {
    const cart = await createService('Active').getCart('cart-1', {
      withInventory: false,
    })

    expect(cart.id).toBe('cart-1')
  })
})
