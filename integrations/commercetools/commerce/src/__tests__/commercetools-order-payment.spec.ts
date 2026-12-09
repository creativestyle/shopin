import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { calledWith, outcomes } from '@core/contracts/testing/mock-calls'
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
  const unread = [...bodies]
  const readCart = mock.fn(async () => ({
    body: unread.length > 1 ? unread.shift() : unread[0],
  }))
  const createPayment = mock.fn<(request: unknown) => Promise<unknown>>(
    async () => ({ body: { id: 'payment-2' } })
  )
  const changeAmountPlanned = mock.fn<(request: unknown) => Promise<unknown>>(
    async () => ({})
  )
  const updatePayment = mock.fn<(request: unknown) => Promise<unknown>>(
    async () => ({})
  )
  const authorizedPaymentId = mock.fn<(id: string) => void>()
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
  const cartService = {
    updateCartWithActions: mock.fn<
      (id: string, actions: unknown) => Promise<unknown>
    >(async () => ({})),
  }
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

/** `fields` laid over `value`: equal to `value` exactly when `value` holds them (Jest's `objectContaining`) */
function withFields(value: unknown, fields: object) {
  return { ...(value as object), ...fields }
}

/** Matches the update that adds a successful authorization of `amount`; other transaction fields are free */
function authorizationOf(amount: number) {
  return (request: unknown) => {
    const transaction = (
      request as { body?: { actions?: { transaction?: unknown }[] } }
    ).body?.actions?.[0]?.transaction
    return isDeepStrictEqual(request, {
      body: {
        version: 3,
        actions: [
          {
            action: 'addTransaction',
            transaction: withFields(transaction, {
              type: 'Authorization',
              state: 'Success',
              amount: EUR(amount),
            }),
          },
        ],
      },
    })
  }
}

describe('CommercetoolsCartPaymentService.getAuthorizedCartVersion', () => {
  for (const [name, body] of [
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
  ] as const) {
    it(`refuses a cart with ${name} with 402`, async () => {
      const { service } = createService(body)

      await assert.rejects(service.getAuthorizedCartVersion('cart-1'), {
        status: HttpStatus.PAYMENT_REQUIRED,
      })
    })
  }

  for (const [name, transaction] of [
    ['an authorization', succeeded(1000)],
    ['a charge', succeeded(1000, 'Charge')],
  ] as const) {
    it(`accepts a cart with ${name} of the total`, async () => {
      const { service } = createService(
        rawCart({ transactions: [transaction] })
      )

      assert.equal(await service.getAuthorizedCartVersion('cart-1'), 7)
    })
  }
})

describe('CommercetoolsOrderService.createOrder payment guard', () => {
  function createOrderService(
    getAuthorizedCartVersion: ReturnType<typeof outcomes>
  ) {
    const createOrder = mock.fn<
      (request: unknown) => { execute: ReturnType<typeof outcomes> }
    >(() => ({
      execute: outcomes({ reject: new Error('stop after create') }),
    }))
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
      outcomes({
        reject: new HttpException('unpaid', HttpStatus.PAYMENT_REQUIRED),
      })
    )

    await assert.rejects(service.createOrder({ cartId: 'cart-1' }), {
      status: HttpStatus.PAYMENT_REQUIRED,
    })
    assert.equal(createOrder.mock.callCount(), 0)
  })

  it('orders an authorized cart at the version it checked', async () => {
    const { service, createOrder } = createOrderService(
      outcomes({ resolve: 7 })
    )

    await assert.rejects(service.createOrder({ cartId: 'cart-1' }), {
      message: /stop after create/,
    })
    assert.ok(
      calledWith(createOrder, (request: unknown) =>
        isDeepStrictEqual(
          request,
          withFields(request, { body: { id: 'cart-1', version: 7 } })
        )
      )
    )
  })
})

describe('CommercetoolsCartPaymentService.recordPaymentAuthorization', () => {
  it('adds a successful authorization of the cart total with the server client', async () => {
    const { service, updatePayment } = createService(rawCart())

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    assert.ok(calledWith(updatePayment, authorizationOf(1000)))
  })

  it('syncs a stale planned amount before authorizing', async () => {
    const { service, changeAmountPlanned, updatePayment } = createService(
      rawCart({ total: 1200, planned: 1000 }),
      rawCart({ total: 1200 })
    )

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    assert.equal(changeAmountPlanned.mock.callCount(), 1)
    assert.ok(calledWith(updatePayment, authorizationOf(1200)))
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

    assert.ok(
      calledWith(createPayment, (request: unknown) =>
        isDeepStrictEqual(request, {
          body: withFields((request as { body?: unknown }).body, {
            amountPlanned: EUR(1500),
          }),
        })
      )
    )
    assert.ok(
      calledWith(cartService.updateCartWithActions, 'cart-1', [
        {
          action: 'removePayment',
          payment: { typeId: 'payment', id: 'payment-1' },
        },
        {
          action: 'addPayment',
          payment: { typeId: 'payment', id: 'payment-2' },
        },
      ])
    )
    assert.ok(calledWith(updatePayment, authorizationOf(1500)))
    assert.ok(calledWith(authorizedPaymentId, 'payment-2'))
  })

  for (const [name, body] of [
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
  ] as const) {
    it(`keeps ${name} that no longer matches the cart`, async () => {
      const { service, createPayment } = createService(body)

      await assert.rejects(service.verifyAndUpdatePaymentAmounts('cart-1'), {
        message: /cannot be updated/,
      })
      assert.equal(createPayment.mock.callCount(), 0)
    })
  }

  it('keeps the first authorization on a repeated confirmation', async () => {
    const { service, updatePayment } = createService(
      rawCart({ transactions: [succeeded(1000)] })
    )

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    assert.equal(updatePayment.mock.callCount(), 0)
  })

  it('accepts a parallel confirmation that got there first', async () => {
    const { service, updatePayment } = createService(
      rawCart(),
      rawCart(),
      rawCart({ transactions: [succeeded(1000)] })
    )
    updatePayment.mock.mockImplementation(async () => {
      throw { statusCode: 409 }
    })

    assert.equal(
      await service.recordPaymentAuthorization('cart-1', 'mocked'),
      undefined
    )
  })

  it('refuses a payment made through another provider', async () => {
    const { service, updatePayment } = createService(rawCart())

    await assert.rejects(
      service.recordPaymentAuthorization('cart-1', 'mollie'),
      BadRequestException
    )
    assert.equal(updatePayment.mock.callCount(), 0)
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

    assert.ok(
      calledWith(cartService.updateCartWithActions, 'cart-1', [
        {
          action: 'removePayment',
          payment: { typeId: 'payment', id: 'payment-1' },
        },
        {
          action: 'addPayment',
          payment: { typeId: 'payment', id: 'payment-2' },
        },
      ])
    )
  })

  for (const [name, body] of [
    [
      'a charged demo payment',
      rawCart({ transactions: [succeeded(1000, 'Charge')] }),
    ],
    [
      "another provider's authorization",
      rawCart({ provider: 'mollie', transactions: [succeeded(1000)] }),
    ],
  ] as const) {
    it(`refuses to replace ${name} with 409`, async () => {
      const { service, createPayment } = createService(body)

      await assert.rejects(
        service.setPaymentMethod('cart-1', prepayment),
        ConflictException
      )
      assert.equal(createPayment.mock.callCount(), 0)
    })
  }
})
