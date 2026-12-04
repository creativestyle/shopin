import { ConflictException } from '@nestjs/common'
import { CartService, PaidOrderService } from '..'
import { MockSessionService } from '@integrations/mock-core'

/** A guest cart with one line, and the mock's paid-order service. */
async function createCart() {
  const logger = { setContext: jest.fn(), warn: jest.fn(), info: jest.fn() }
  const sessions = new MockSessionService({
    getAccessToken: async () => undefined,
  } as never)
  const carts = new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    logger as never,
    sessions
  )
  const cart = await carts.addToCart(
    (await carts.createCart()).id,
    'p-1',
    'v-1'
  )
  return { carts, cart, paidOrder: new PaidOrderService(logger as never) }
}

describe('mock PaidOrderService.createOrder', () => {
  it('orders a cart paid in full once, and finds that order', async () => {
    const { cart, paidOrder } = await createCart()

    const order = await paidOrder.createOrder(cart.id, cart.grandTotal)

    expect(order).not.toBeNull()
    expect(await paidOrder.findOrder(cart.id)).toEqual(order)
    await expect(
      paidOrder.createOrder(cart.id, cart.grandTotal)
    ).rejects.toBeInstanceOf(ConflictException)
  })

  it('orders nothing when the cart grew after the payment', async () => {
    const { carts, cart, paidOrder } = await createCart()
    const paid = cart.grandTotal
    await carts.addToCart(cart.id, 'p-2', 'v-1')

    expect(await paidOrder.createOrder(cart.id, paid)).toBeNull()
    expect(await paidOrder.findOrder(cart.id)).toBeNull()
  })
})
