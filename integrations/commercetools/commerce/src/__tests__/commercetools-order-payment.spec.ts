import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
} from '@nestjs/common'
import { CartPaymentService, OrderService } from '..'

type Money = { centAmount: number; currencyCode: string }
type Transaction = { type: string; state: string; amount: Money }

const EUR = (centAmount: number): Money => ({ centAmount, currencyCode: 'EUR' })

const succeeded = (amount: number, type = 'Authorization'): Transaction => ({
  type,
  state: 'Success',
  amount: EUR(amount),
})

/** A platform cart with its payment expanded, as `getCartWithPayment` reads it. */
function rawCart({
  total = 1000,
  planned = total,
  provider = 'mocked',
  paymentId = 'payment-1',
  transactions = [],
  withPayment = true,
}: {
  total?: number
  planned?: number
  provider?: string
  paymentId?: string
  transactions?: Transaction[]
  withPayment?: boolean
} = {}) {
  return {
    id: 'cart-1',
    version: 7,
    totalPrice: EUR(total),
    lineItems: [],
    paymentInfo: withPayment
      ? {
          payments: [
            {
              typeId: 'payment',
              id: paymentId,
              obj: {
                version: 3,
                paymentMethodInfo: {
                  method: 'invoice',
                  paymentInterface: provider,
                },
                amountPlanned: EUR(planned),
                transactions: transactions.map((t, i) => ({
                  id: `t-${i}`,
                  ...t,
                })),
              },
            },
          ],
        }
      : undefined,
  }
}

/** Each cart read answers the next body; the last one repeats. */
function createService(...bodies: unknown[]) {
  const readCart = jest.fn()
  for (const body of bodies) {
    readCart.mockResolvedValueOnce({ body })
  }
  readCart.mockResolvedValue({ body: bodies.at(-1) })
  const createPayment = jest
    .fn()
    .mockResolvedValue({ body: { id: 'payment-2' } })
  const changeAmountPlanned = jest.fn().mockResolvedValue({})
  const updatePayment = jest.fn().mockResolvedValue({})
  const authorizedPaymentId = jest.fn()
  const client = {
    me: () => ({
      carts: () => ({
        withId: () => ({ get: () => ({ execute: readCart }) }),
      }),
      payments: () => ({
        post: (request: unknown) => ({ execute: () => createPayment(request) }),
        withId: () => ({
          post: (request: unknown) => ({
            execute: () => changeAmountPlanned(request),
          }),
        }),
      }),
    }),
  }
  const serverClient = {
    payments: () => ({
      withId: ({ ID }: { ID: string }) => {
        authorizedPaymentId(ID)
        return {
          post: (request: unknown) => ({
            execute: () => updatePayment(request),
          }),
        }
      },
    }),
  }
  const cartService = { updateCartWithActions: jest.fn().mockResolvedValue({}) }
  const service = new CartPaymentService(
    { getClient: async () => client } as never,
    cartService as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    { getClient: () => serverClient } as never
  )
  return {
    service,
    cartService,
    createPayment,
    changeAmountPlanned,
    updatePayment,
    authorizedPaymentId,
  }
}

function authorizationOf(amount: number) {
  return {
    body: {
      version: 3,
      actions: [
        {
          action: 'addTransaction',
          transaction: expect.objectContaining({
            type: 'Authorization',
            state: 'Success',
            amount: EUR(amount),
          }),
        },
      ],
    },
  }
}

describe('CommercetoolsCartPaymentService.getAuthorizedCartVersion', () => {
  it.each([
    ['no payment', rawCart({ withPayment: false })],
    ['a payment without transactions', rawCart()],
    [
      'a pending authorization',
      rawCart({
        transactions: [
          { type: 'Authorization', state: 'Pending', amount: EUR(1000) },
        ],
      }),
    ],
    [
      'an authorization below the cart total',
      rawCart({ transactions: [succeeded(900)] }),
    ],
    [
      'an authorization in another currency',
      rawCart({
        transactions: [
          {
            type: 'Authorization',
            state: 'Success',
            amount: { centAmount: 1000, currencyCode: 'USD' },
          },
        ],
      }),
    ],
    [
      'a cancelled authorization',
      rawCart({
        transactions: [succeeded(1000), succeeded(1000, 'CancelAuthorization')],
      }),
    ],
  ])('refuses a cart with %s with 402', async (_, body) => {
    const { service } = createService(body)

    await expect(
      service.getAuthorizedCartVersion('cart-1')
    ).rejects.toMatchObject({
      status: HttpStatus.PAYMENT_REQUIRED,
    })
  })

  it.each([
    ['an authorization', succeeded(1000)],
    ['a charge', succeeded(1000, 'Charge')],
  ])('accepts a cart with %s of the total', async (_, transaction) => {
    const { service } = createService(rawCart({ transactions: [transaction] }))

    await expect(service.getAuthorizedCartVersion('cart-1')).resolves.toBe(7)
  })
})

describe('CommercetoolsOrderService.createOrder payment guard', () => {
  function createOrderService(getAuthorizedCartVersion: jest.Mock) {
    const createOrder = jest.fn().mockReturnValue({
      execute: jest.fn().mockRejectedValue(new Error('stop after create')),
    })
    const client = { me: () => ({ orders: () => ({ post: createOrder }) }) }
    const service = new OrderService(
      { getClient: async () => client } as never,
      { getCurrentLanguage: () => 'en-US' } as never,
      { getAuthorizedCartVersion } as never
    )
    return { service, createOrder }
  }

  it('places no order for a cart that is not paid', async () => {
    const { service, createOrder } = createOrderService(
      jest
        .fn()
        .mockRejectedValue(
          new HttpException('unpaid', HttpStatus.PAYMENT_REQUIRED)
        )
    )

    await expect(
      service.createOrder({ cartId: 'cart-1' })
    ).rejects.toMatchObject({ status: HttpStatus.PAYMENT_REQUIRED })
    expect(createOrder).not.toHaveBeenCalled()
  })

  it('orders an authorized cart at the version it checked', async () => {
    const { service, createOrder } = createOrderService(
      jest.fn().mockResolvedValue(7)
    )

    await expect(service.createOrder({ cartId: 'cart-1' })).rejects.toThrow(
      'stop after create'
    )
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ body: { id: 'cart-1', version: 7 } })
    )
  })
})

describe('CommercetoolsCartPaymentService.recordPaymentAuthorization', () => {
  it('adds a successful authorization of the cart total with the server client', async () => {
    const { service, updatePayment } = createService(rawCart())

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    expect(updatePayment).toHaveBeenCalledWith(authorizationOf(1000))
  })

  it('syncs a stale planned amount before authorizing', async () => {
    const { service, changeAmountPlanned, updatePayment } = createService(
      rawCart({ total: 1200, planned: 1000 }),
      rawCart({ total: 1200 })
    )

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    expect(changeAmountPlanned).toHaveBeenCalledTimes(1)
    expect(updatePayment).toHaveBeenCalledWith(authorizationOf(1200))
  })

  it('replaces an authorization that no longer covers the cart', async () => {
    const {
      service,
      cartService,
      createPayment,
      updatePayment,
      authorizedPaymentId,
    } = createService(
      rawCart({ total: 1500, planned: 1000, transactions: [succeeded(1000)] }),
      rawCart({ total: 1500, paymentId: 'payment-2' })
    )

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    expect(createPayment).toHaveBeenCalledWith({
      body: expect.objectContaining({ amountPlanned: EUR(1500) }),
    })
    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      {
        action: 'removePayment',
        payment: { typeId: 'payment', id: 'payment-1' },
      },
      { action: 'addPayment', payment: { typeId: 'payment', id: 'payment-2' } },
    ])
    expect(updatePayment).toHaveBeenCalledWith(authorizationOf(1500))
    expect(authorizedPaymentId).toHaveBeenCalledWith('payment-2')
  })

  it.each([
    [
      'a charged payment',
      rawCart({
        total: 1500,
        planned: 1000,
        transactions: [succeeded(1000, 'Charge')],
      }),
    ],
    [
      "another provider's authorization",
      rawCart({
        total: 1500,
        planned: 1000,
        provider: 'mollie',
        transactions: [succeeded(1000)],
      }),
    ],
  ])('keeps %s that no longer matches the cart', async (_, body) => {
    const { service, createPayment } = createService(body)

    await expect(
      service.verifyAndUpdatePaymentAmounts('cart-1')
    ).rejects.toThrow('cannot be updated')
    expect(createPayment).not.toHaveBeenCalled()
  })

  it('keeps the first authorization on a repeated confirmation', async () => {
    const { service, updatePayment } = createService(
      rawCart({ transactions: [succeeded(1000)] })
    )

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    expect(updatePayment).not.toHaveBeenCalled()
  })

  it('accepts a parallel confirmation that got there first', async () => {
    const { service, updatePayment } = createService(
      rawCart(),
      rawCart(),
      rawCart({ transactions: [succeeded(1000)] })
    )
    updatePayment.mockRejectedValue({ statusCode: 409 })

    await expect(
      service.recordPaymentAuthorization('cart-1', 'mocked')
    ).resolves.toBeUndefined()
  })

  it('refuses a payment made through another provider', async () => {
    const { service, updatePayment } = createService(rawCart())

    await expect(
      service.recordPaymentAuthorization('cart-1', 'mollie')
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(updatePayment).not.toHaveBeenCalled()
  })
})

describe('CommercetoolsCartPaymentService.setPaymentMethod on a processed payment', () => {
  const prepayment = {
    paymentMethodId: 'bank-transfer',
    provider: 'mocked',
    paymentMethodName: 'Prepayment',
  }

  it('replaces a demo authorization with the newly chosen method', async () => {
    const { service, cartService } = createService(
      rawCart({ transactions: [succeeded(1000)] })
    )

    await service.setPaymentMethod('cart-1', prepayment)

    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      {
        action: 'removePayment',
        payment: { typeId: 'payment', id: 'payment-1' },
      },
      { action: 'addPayment', payment: { typeId: 'payment', id: 'payment-2' } },
    ])
  })

  it.each([
    [
      'a charged demo payment',
      rawCart({ transactions: [succeeded(1000, 'Charge')] }),
    ],
    [
      "another provider's authorization",
      rawCart({ provider: 'mollie', transactions: [succeeded(1000)] }),
    ],
  ])('refuses to replace %s with 409', async (_, body) => {
    const { service, createPayment } = createService(body)

    await expect(
      service.setPaymentMethod('cart-1', prepayment)
    ).rejects.toBeInstanceOf(ConflictException)
    expect(createPayment).not.toHaveBeenCalled()
  })
})
