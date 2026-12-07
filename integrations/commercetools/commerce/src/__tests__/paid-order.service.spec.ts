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
const amount = { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 }
const paid = { id: 'psp-1', amount, status: 'paid' as const }
/** The cart's commercetools Payment (expanded), created at method choice; `interfaceId` once a payment is recorded. */
const paymentInfo = (interfaceId?: string) => ({
  payments: [
    { typeId: 'payment', id: 'ct-pay-1', obj: { version: 3, interfaceId } },
  ],
})
const rawCart = {
  id: 'cart-1',
  version: 7,
  totalPrice: money(2000),
  lineItems: [],
  paymentInfo: paymentInfo(),
}
const rawOrder = {
  id: 'order-1',
  version: 1,
  orderNumber: '1001',
  createdAt: '2026-01-01T00:00:00.000Z',
  totalPrice: money(2000),
  lineItems: [],
  orderState: 'Open',
  paymentInfo: paymentInfo('psp-1'),
}

const httpError = (statusCode: number) =>
  Object.assign(new Error(`HTTP ${statusCode}`), { statusCode })

/** The project API as far as the service uses it: read a cart, record its payment, post and query orders. */
function createService({
  cart = async (): Promise<unknown> => rawCart,
  order = async (): Promise<unknown> => rawOrder,
  payment = async (): Promise<unknown> => ({}),
} = {}) {
  const post = jest.fn(() => ({
    execute: async () => ({ body: await order() }),
  }))
  const paymentPost = jest.fn(() => ({
    execute: async () => ({ body: await payment() }),
  }))
  const cartGet = jest.fn(() => ({
    execute: async () => ({ body: await cart() }),
  }))
  const ordersGet = jest.fn(() => ({
    execute: async () => ({ body: { results: [await order()] } }),
  }))
  const client = {
    carts: () => ({ withId: () => ({ get: cartGet }) }),
    payments: () => ({ withId: () => ({ post: paymentPost }) }),
    orders: () => ({ post, get: ordersGet }),
  }
  const service = new PaidOrderService(
    { getClient: () => client } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return { service, post, paymentPost, cartGet, ordersGet }
}

describe('commercetools PaidOrderService.findOrder', () => {
  it('returns the order with the payment id it was created with, read through the expanded payment', async () => {
    const { service, ordersGet } = createService()

    const found = await service.findOrder('cart-1')

    expect(found?.order.id).toBe('order-1')
    expect(found?.paymentId).toBe('psp-1')
    expect(ordersGet).toHaveBeenCalledWith({
      queryArgs: expect.objectContaining({
        where: 'cart(id="cart-1")',
        expand: expect.arrayContaining(['paymentInfo.payments[*]']),
      }),
    })
  })

  it('returns no payment id for an order whose payment recorded none', async () => {
    const { service } = createService({
      order: async () => ({ ...rawOrder, paymentInfo: paymentInfo() }),
    })

    expect(await service.findOrder('cart-1')).toEqual({
      order: expect.objectContaining({ id: 'order-1' }),
      paymentId: undefined,
    })
  })
})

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
    ['paid', 'Charge'],
    ['authorized', 'Authorization'],
  ] as const)(
    "records a %s payment on the cart's payment before ordering",
    async (status, type) => {
      const { service, paymentPost, post, cartGet } = createService()

      await service.createOrder('cart-1', { ...paid, status })

      // The cart's payment is read expanded: its version and interfaceId
      expect(cartGet).toHaveBeenCalledWith({
        queryArgs: {
          expand: expect.arrayContaining(['paymentInfo.payments[*]']),
        },
      })

      expect(paymentPost).toHaveBeenCalledWith({
        body: {
          version: 3,
          actions: [
            { action: 'setInterfaceId', interfaceId: 'psp-1' },
            {
              action: 'addTransaction',
              transaction: {
                type,
                amount: money(2000),
                state: 'Success',
                interactionId: 'psp-1',
              },
            },
          ],
        },
      })
      expect(paymentPost.mock.invocationCallOrder[0]).toBeLessThan(
        post.mock.invocationCallOrder[0]
      )
    }
  )

  it('orders a cart whose payment this payment recorded already, without recording it twice', async () => {
    const { service, paymentPost, post } = createService({
      cart: async () => ({ ...rawCart, paymentInfo: paymentInfo('psp-1') }),
    })

    expect((await service.createOrder('cart-1', paid))?.id).toBe('order-1')
    expect(paymentPost).not.toHaveBeenCalled()
    expect(post).toHaveBeenCalled()
  })

  it.each([
    ['recorded for another payment', paymentInfo('psp-0')],
    ['without a payment', { payments: [] }],
  ])('refuses for good, and orders nothing, a cart %s', async (_, info) => {
    const { service, paymentPost, post } = createService({
      cart: async () => ({ ...rawCart, paymentInfo: info }),
    })

    await expect(service.createOrder('cart-1', paid)).rejects.toBeInstanceOf(
      UnprocessableEntityException
    )
    expect(paymentPost).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it('reports a payment changed since it was read as a conflict, and orders nothing', async () => {
    const { service, post } = createService({
      payment: async () => {
        throw httpError(409)
      },
    })

    await expect(service.createOrder('cart-1', paid)).rejects.toBeInstanceOf(
      ConflictException
    )
    expect(post).not.toHaveBeenCalled()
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
