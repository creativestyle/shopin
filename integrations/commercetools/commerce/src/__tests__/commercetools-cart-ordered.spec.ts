import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { NotFoundException } from '@nestjs/common'
import { CartService } from '..'
import { fakeStores } from './fake-stores'

function createService(cartState: string) {
  const cart = {
    id: 'cart-1',
    version: 3,
    cartState,
    lineItems: [],
    totalPrice: { centAmount: 1000, currencyCode: 'EUR', fractionDigits: 2 },
  }
  const client = {
    inStoreKeyWithStoreKeyValue: (): unknown => client,
    me: () => ({
      carts: () => ({
        withId: () => ({
          get: () => ({ execute: async () => ({ body: cart }) }),
          post: () => assert.fail('wrote to the cart'),
        }),
      }),
    }),
  }
  return new CartService(
    { getClient: async () => client } as never,
    { getClient: () => undefined } as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    fakeStores()
  )
}

describe('CommercetoolsCartService.getCart for an ordered cart', () => {
  it('reports a cart already ordered as not found, so the shop starts a new one', async () => {
    await assert.rejects(
      createService('Ordered').getCart('cart-1', { withInventory: false }),
      NotFoundException
    )
  })

  it('still reads an active cart', async () => {
    const cart = await createService('Active').getCart('cart-1', {
      withInventory: false,
    })

    assert.equal(cart.id, 'cart-1')
  })
})

describe('CommercetoolsCartService.addToCart for an ordered cart', () => {
  it('reports it as not found and writes nothing, so the shop adds to a new one', async () => {
    const service = createService('Ordered')
    // No product to check stock for: the cart alone decides
    Object.assign(service, { publishedProduct: async () => undefined })

    await assert.rejects(service.addToCart('cart-1', 'p-1'), NotFoundException)
  })
})
