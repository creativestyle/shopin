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
const charged = {
  id: 'tx-1',
  type: 'Charge',
  state: 'Success',
  amount: money(2000),
}
/** The shop's mark on an attempt: a Refund it has not accepted yet, for the attempt's own provider id. */
const refundDue = (interactionId: string) => ({
  id: 'tx-2',
  type: 'Refund',
  state: 'Initial',
  amount: money(2000),
  interactionId,
})
/** A cart's commercetools Payments (expanded), `ct-pay-1` first: one per attempt, by the provider's id (`interfaceId`). */
const paymentInfo = (
  ...attempts: { interfaceId?: string; transactions?: object[] }[]
) => ({
  payments: attempts.map((attempt, index) => ({
    typeId: 'payment',
    id: `ct-pay-${index + 1}`,
    obj: { version: 3, ...attempt },
  })),
})
const rawCart = {
  id: 'cart-1',
  version: 7,
  totalPrice: money(2000),
  lineItems: [],
  paymentInfo: paymentInfo({ interfaceId: 'psp-1' }),
}
const rawOrder = {
  id: 'order-1',
  version: 1,
  orderNumber: '1001',
  createdAt: '2026-01-01T00:00:00.000Z',
  totalPrice: money(2000),
  lineItems: [],
  orderState: 'Open',
  paymentInfo: paymentInfo({ interfaceId: 'psp-1', transactions: [charged] }),
}

const httpError = (statusCode: number) =>
  Object.assign(new Error(`HTTP ${statusCode}`), { statusCode })

/** The project API as far as the service uses it: read a cart, record its payment, post and query orders. */
function createService({
  cart = async (): Promise<unknown> => rawCart,
  order = async (): Promise<unknown> => rawOrder,
  payment = async (): Promise<unknown> => ({}),
  payments = async (): Promise<unknown[]> => [],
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
  const paymentWithId = jest.fn(() => ({ post: paymentPost }))
  const paymentsGet = jest.fn(() => ({
    execute: async () => ({ body: { results: await payments() } }),
  }))
  const client = {
    carts: () => ({ withId: () => ({ get: cartGet }) }),
    payments: () => ({ withId: paymentWithId, get: paymentsGet }),
    orders: () => ({ post, get: ordersGet }),
  }
  const service = new PaidOrderService(
    { getClient: () => client } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return {
    service,
    post,
    paymentPost,
    paymentWithId,
    paymentsGet,
    cartGet,
    ordersGet,
  }
}

describe('commercetools PaidOrderService.findOrder', () => {
  it('returns the order with the payment that paid it, read through the expanded payments', async () => {
    const { service, ordersGet } = createService({
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo(
          { interfaceId: 'psp-0', transactions: [charged, refundDue('psp-0')] },
          { interfaceId: 'psp-1', transactions: [charged] }
        ),
      }),
    })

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

  it('still names the payer after a refund of its own (a return of goods)', async () => {
    const { service } = createService({
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo({
          interfaceId: 'psp-1',
          transactions: [
            charged,
            { ...refundDue('refund-77'), state: 'Success' },
          ],
        }),
      }),
    })

    expect((await service.findOrder('cart-1'))?.paymentId).toBe('psp-1')
  })

  it('returns no payment id for an order no payment paid', async () => {
    const { service } = createService({
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo({ interfaceId: 'psp-1' }),
      }),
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
    "records a %s payment on its own attempt's Payment before ordering",
    async (status, type) => {
      const { service, paymentPost, paymentWithId, post, cartGet } =
        createService({
          cart: async () => ({
            ...rawCart,
            paymentInfo: paymentInfo(
              { interfaceId: 'psp-0' },
              { interfaceId: 'psp-1' }
            ),
          }),
        })

      await service.createOrder('cart-1', { ...paid, status })

      // The cart's payments are read expanded: their versions and interfaceIds
      expect(cartGet).toHaveBeenCalledWith({
        queryArgs: {
          expand: expect.arrayContaining(['paymentInfo.payments[*]']),
        },
      })

      expect(paymentWithId).toHaveBeenCalledWith({ ID: 'ct-pay-2' })
      expect(paymentPost).toHaveBeenCalledWith({
        body: {
          version: 3,
          actions: [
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

  it('orders a cart this payment was recorded on already, without recording it twice', async () => {
    const { service, paymentPost, post } = createService({
      cart: async () => ({
        ...rawCart,
        paymentInfo: paymentInfo({
          interfaceId: 'psp-1',
          transactions: [charged],
        }),
      }),
    })

    expect((await service.createOrder('cart-1', paid))?.id).toBe('order-1')
    expect(paymentPost).not.toHaveBeenCalled()
    expect(post).toHaveBeenCalled()
  })

  it.each([
    ['never started on the cart', paymentInfo({ interfaceId: 'psp-0' }, {})],
    ['on a cart without payments', { payments: [] }],
    [
      'marked refund due',
      paymentInfo({
        interfaceId: 'psp-1',
        transactions: [charged, refundDue('psp-1')],
      }),
    ],
  ])('refuses for good, and orders nothing, a payment %s', async (_, info) => {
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

describe('commercetools PaidOrderService.markRefundDue', () => {
  it('marks its attempt refund due: a Refund of the amount paid, not yet accepted by the payment service', async () => {
    const { service, paymentPost, paymentWithId } = createService({
      cart: async () => ({
        ...rawCart,
        cartState: 'Ordered',
        paymentInfo: paymentInfo(
          { interfaceId: 'psp-0', transactions: [charged] },
          { interfaceId: 'psp-1', transactions: [charged] }
        ),
      }),
    })

    await service.markRefundDue('cart-1', paid)

    expect(paymentWithId).toHaveBeenCalledWith({ ID: 'ct-pay-2' })
    expect(paymentPost).toHaveBeenCalledWith({
      body: {
        version: 3,
        actions: [
          {
            action: 'addTransaction',
            transaction: {
              type: 'Refund',
              amount: money(2000),
              state: 'Initial',
              interactionId: 'psp-1',
            },
          },
        ],
      },
    })
  })

  it.each([
    ['paid', 'Charge', 'Refund'],
    ['authorized', 'Authorization', 'CancelAuthorization'],
  ] as const)(
    'records a %s attempt that never paid for an order (its amount was not the cart total), and marks it: %s, then %s',
    async (status, taken, release) => {
      const { service, paymentPost, paymentWithId } = createService()

      await service.markRefundDue('cart-1', { ...paid, status })

      expect(paymentWithId).toHaveBeenCalledWith({ ID: 'ct-pay-1' })
      const transaction = { amount: money(2000), interactionId: 'psp-1' }
      expect(paymentPost).toHaveBeenCalledWith({
        body: {
          version: 3,
          actions: [
            {
              action: 'addTransaction',
              transaction: { ...transaction, type: taken, state: 'Success' },
            },
            {
              action: 'addTransaction',
              transaction: { ...transaction, type: release, state: 'Initial' },
            },
          ],
        },
      })
    }
  )

  it('marks the payment itself when its cart is gone (commercetools deletes idle carts, a Payment stays)', async () => {
    const { service, paymentsGet, paymentWithId, paymentPost } = createService({
      cart: async () => {
        throw httpError(404)
      },
      payments: async () => [
        { id: 'ct-pay-9', version: 4, interfaceId: 'psp-1' },
      ],
    })

    await service.markRefundDue('cart-1', paid)

    expect(paymentsGet).toHaveBeenCalledWith({
      queryArgs: expect.objectContaining({ where: 'interfaceId="psp-1"' }),
    })
    expect(paymentWithId).toHaveBeenCalledWith({ ID: 'ct-pay-9' })
    expect(paymentPost).toHaveBeenCalledWith({
      body: {
        version: 4,
        actions: [
          expect.objectContaining({
            transaction: expect.objectContaining({ type: 'Charge' }),
          }),
          expect.objectContaining({
            transaction: expect.objectContaining({
              type: 'Refund',
              state: 'Initial',
              interactionId: 'psp-1',
            }),
          }),
        ],
      },
    })
  })

  it('marks the payment itself when its cart no longer lists it (a method change raced its start)', async () => {
    const { service, paymentWithId, paymentPost } = createService({
      cart: async () => ({ ...rawCart, paymentInfo: paymentInfo({}) }),
      payments: async () => [
        { id: 'ct-pay-9', version: 4, interfaceId: 'psp-1' },
      ],
    })

    await service.markRefundDue('cart-1', paid)

    expect(paymentWithId).toHaveBeenCalledWith({ ID: 'ct-pay-9' })
    expect(paymentPost).toHaveBeenCalledWith({
      body: {
        version: 4,
        actions: [
          expect.objectContaining({
            transaction: expect.objectContaining({ type: 'Charge' }),
          }),
          expect.objectContaining({
            transaction: expect.objectContaining({
              type: 'Refund',
              interactionId: 'psp-1',
            }),
          }),
        ],
      },
    })
  })

  it('leaves a payment found by itself alone when it is already marked', async () => {
    const { service, paymentPost } = createService({
      cart: async () => {
        throw httpError(404)
      },
      payments: async () => [
        {
          id: 'ct-pay-9',
          version: 4,
          interfaceId: 'psp-1',
          transactions: [charged, refundDue('psp-1')],
        },
      ],
    })

    await service.markRefundDue('cart-1', paid)

    expect(paymentPost).not.toHaveBeenCalled()
  })

  it('marks nothing when neither the cart nor a payment of that id is there', async () => {
    const { service, paymentPost } = createService({
      cart: async () => {
        throw httpError(404)
      },
    })

    await expect(service.markRefundDue('cart-1', paid)).resolves.toBeUndefined()
    expect(paymentPost).not.toHaveBeenCalled()
  })

  it.each([
    [
      'an attempt already marked',
      paymentInfo({
        interfaceId: 'psp-1',
        transactions: [charged, refundDue('psp-1')],
      }),
    ],
    [
      'a payment never started on the cart',
      paymentInfo({ interfaceId: 'psp-0' }),
    ],
  ])('leaves %s alone', async (_, info) => {
    const { service, paymentPost } = createService({
      cart: async () => ({ ...rawCart, paymentInfo: info }),
    })

    await service.markRefundDue('cart-1', paid)

    expect(paymentPost).not.toHaveBeenCalled()
  })

  it('reports a payment changed since it was read as a conflict', async () => {
    const { service } = createService({
      payment: async () => {
        throw httpError(409)
      },
    })

    await expect(service.markRefundDue('cart-1', paid)).rejects.toBeInstanceOf(
      ConflictException
    )
  })
})
