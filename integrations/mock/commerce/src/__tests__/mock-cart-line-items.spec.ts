import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { LineItemNotSoldError } from '@core/contracts/cart/cart'
import { createCartService } from './create-cart-service'

describe('mock CartService line items', () => {
  it('adds every line with its variant and quantity in one update', async () => {
    const service = createCartService()
    const { id, version } = await service.createCart()

    const cart = await service.addLineItems(id, [
      { productId: 'p-1', variantId: '2', quantity: 3 },
      { productId: 'p-2', quantity: 1 },
    ])

    assert.deepEqual(
      cart.lineItems.map(({ productId, variantId, quantity }) => ({
        productId,
        variantId,
        quantity,
      })),
      [
        { productId: 'p-1', variantId: '2', quantity: 3 },
        { productId: 'p-2', variantId: undefined, quantity: 1 },
      ]
    )
    assert.equal(cart.itemCount, 4)
    assert.equal(cart.grandTotal.regularPriceInCents, 4000)
    assert.equal(cart.version, (version ?? 0) + 1)
  })

  it('adds none of the lines when one names no product', async () => {
    const service = createCartService()
    const { id } = await service.createCart()

    await assert.rejects(
      service.addLineItems(id, [
        { productId: 'p-1', quantity: 1 },
        { productId: 'zzz-no-such-product', quantity: 1 },
      ]),
      LineItemNotSoldError
    )
    assert.deepEqual((await service.getCart(id)).lineItems, [])
  })

  it('refuses a single line that names no product', async () => {
    const service = createCartService()
    const { id } = await service.createCart()

    await assert.rejects(
      service.addToCart(id, 'ZZZ-no-such-product'),
      LineItemNotSoldError
    )
  })
})
