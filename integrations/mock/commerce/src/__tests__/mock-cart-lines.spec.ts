import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BadRequestException } from '@nestjs/common'
import { createCartService } from './create-cart-service'

describe('mock CartService lines', () => {
  for (const variantId of ['abc', '0', '1.5', '91']) {
    it(`refuses variant "${variantId}", which no mock product has, and leaves the cart as it was`, async () => {
      const service = createCartService()
      const { id } = await service.createCart()
      const before = await service.addToCart(id, 'p-1', '1')

      await assert.rejects(
        service.addToCart(id, 'p-1', variantId),
        BadRequestException
      )
      assert.deepEqual(await service.getCart(id), before)
    })
  }
  it('accepts the highest variant id a mock product can have', async () => {
    const service = createCartService()
    const { id } = await service.createCart()

    const cart = await service.addToCart(id, 'p-1', '90')

    assert.equal(cart.lineItems[0]?.variantId, '90')
  })
})
