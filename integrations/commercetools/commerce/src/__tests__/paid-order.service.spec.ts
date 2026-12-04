import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { PaidOrderService } from '../services/paid-order.service'

const money = (centAmount: number, currencyCode = 'EUR') => ({
  centAmount,
  currencyCode,
})
const paid = { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 }
const rawCart = {
  id: 'cart-1',
  version: 7,
  totalPrice: money(2000),
  lineItems: [],
}
const rawOrder = {
  id: 'order-1',
  version: 1,
  orderNumber: '1001',
  createdAt: '2026-01-01T00:00:00.000Z',
  totalPrice: money(2000),
  lineItems: [],
  orderState: 'Open',
}

const httpError = (statusCode: number) =>
  Object.assign(new Error(`HTTP ${statusCode}`), { statusCode })

/** The project API as far as the service uses it: read a cart, post an order. */
function createService({
  cart = async (): Promise<unknown> => rawCart,
  order = async (): Promise<unknown> => rawOrder,
} = {}) {
  const post = jest.fn(() => ({
    execute: async () => ({ body: await order() }),
  }))
  const client = {
    carts: () => ({
      withId: () => ({
        get: () => ({ execute: async () => ({ body: await cart() }) }),
      }),
    }),
    orders: () => ({ post }),
  }
  const service = new PaidOrderService(
    { getClient: () => client } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return { service, post }
}

describe('commercetools PaidOrderService.createOrder', () => {
  it('orders the cart at the version whose total it checked', async () => {
    const { service, post } = createService()

    const order = await service.createOrder('cart-1', paid)

    expect(order?.id).toBe('order-1')
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { cart: { typeId: 'cart', id: 'cart-1' }, version: 7 },
      })
    )
  })

  it.each([
    ['total', { ...rawCart, totalPrice: money(2500) }],
    ['currency', { ...rawCart, totalPrice: money(2000, 'USD') }],
  ])(
    'orders nothing when the cart %s is not what was paid',
    async (_, cart) => {
      const { service, post } = createService({ cart: async () => cart })

      expect(await service.createOrder('cart-1', paid)).toBeNull()
      expect(post).not.toHaveBeenCalled()
    }
  )

  it('reports a cart changed or already ordered since the check as a conflict', async () => {
    const { service } = createService({
      order: async () => {
        throw httpError(409)
      },
    })

    await expect(service.createOrder('cart-1', paid)).rejects.toBeInstanceOf(
      ConflictException
    )
  })

  it('reports a cart already ordered as a conflict, and posts nothing', async () => {
    const { service, post } = createService({
      cart: async () => ({ ...rawCart, cartState: 'Ordered' }),
    })

    await expect(service.createOrder('cart-1', paid)).rejects.toBeInstanceOf(
      ConflictException
    )
    expect(post).not.toHaveBeenCalled()
  })

  it.each([400, 422])(
    'reports a %i refusal as the neutral refusal',
    async (status) => {
      const { service } = createService({
        order: async () => {
          throw httpError(status)
        },
      })

      await expect(service.createOrder('cart-1', paid)).rejects.toBeInstanceOf(
        UnprocessableEntityException
      )
    }
  )

  it.each([
    [503, 'a server error'],
    [0, 'no answer'],
    [429, 'rate limited'],
    [401, 'an expired token'],
    [403, 'a missing scope'],
  ])('lets %i (%s) through as it is, so it can be retried', async (status) => {
    const outage = httpError(status)
    const { service } = createService({
      order: async () => {
        throw outage
      },
    })

    await expect(service.createOrder('cart-1', paid)).rejects.toBe(outage)
  })

  it('reports a cart that does not exist as not found', async () => {
    const { service, post } = createService({
      cart: async () => {
        throw httpError(404)
      },
    })

    await expect(service.createOrder('cart-1', paid)).rejects.toBeInstanceOf(
      NotFoundException
    )
    expect(post).not.toHaveBeenCalled()
  })
})
