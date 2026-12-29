import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { ConflictException } from '@nestjs/common'
import { CartPaymentService } from '../services/cart-payment.service'

const money = (centAmount: number) => ({ centAmount, currencyCode: 'EUR' })

type Transaction = { type: string; state: string; interactionId?: string }
type Payment = {
  method: string
  interfaceId?: string
  transactions?: Transaction[]
}

/** A shopper's cart with its payments expanded, `pay-1` first; the owner as commercetools records it. */
function cart(
  payments: Payment[],
  owner: { customerId?: string; anonymousId?: string } = {}
) {
  return {
    id: 'cart-1',
    version: 7,
    totalPrice: { ...money(2000), fractionDigits: 2 },
    lineItems: [],
    ...owner,
    paymentInfo: {
      payments: payments.map((payment, index) => ({
        typeId: 'payment',
        id: `pay-${index + 1}`,
        obj: {
          version: 3,
          interfaceId: payment.interfaceId,
          paymentMethodInfo: {
            method: payment.method,
            paymentInterface: 'psp',
          },
          amountPlanned: { ...money(2000), fractionDigits: 2 },
          transactions: payment.transactions?.map((t, i) => ({
            id: `tx-${i}`,
            amount: { ...money(2000), fractionDigits: 2 },
            ...t,
          })),
        },
      })),
    },
  }
}

/** The shopper's client reads the cart and makes the method-choice payment; the project API makes attempts. */
function createService(body: unknown) {
  const createPayment = mock.fn<(request: unknown) => Promise<unknown>>(
    async () => ({ body: { id: 'pay-9' } })
  )
  const client = {
    me: () => ({
      carts: () => ({
        withId: () => ({ get: () => ({ execute: async () => ({ body }) }) }),
      }),
      payments: () => ({
        post: (request: unknown) => ({ execute: () => createPayment(request) }),
      }),
    }),
  }
  const serverCreatePayment = mock.fn<(request: unknown) => Promise<unknown>>(
    async () => ({ body: { id: 'pay-9' } })
  )
  const serverUpdatePayment = mock.fn<
    (id: string, request: unknown) => Promise<unknown>
  >(async () => ({ body: {} }))
  const server = {
    payments: () => ({
      post: (request: unknown) => ({
        execute: () => serverCreatePayment(request),
      }),
      withId: ({ ID }: { ID: string }) => ({
        post: (request: unknown) => ({
          execute: () => serverUpdatePayment(ID, request),
        }),
      }),
    }),
  }
  const cartService = {
    myCarts: async () => client.me().carts(),
    updateCartWithActions: mock.fn<(...args: unknown[]) => Promise<unknown>>(
      async () => ({})
    ),
    mapCart: mock.fn<(...args: unknown[]) => Promise<unknown>>(
      async () => ({})
    ),
  }
  const service = new CartPaymentService(
    { getClient: async () => client } as never,
    cartService as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    { getClient: () => server } as never
  )
  return {
    service,
    cartService,
    createPayment,
    serverCreatePayment,
    serverUpdatePayment,
  }
}

const addNew = {
  action: 'addPayment',
  payment: { typeId: 'payment', id: 'pay-9' },
}

const request = {
  paymentMethodId: 'invoice',
  provider: 'psp',
  paymentMethodName: 'Invoice',
}

describe('CommercetoolsCartPaymentService setPaymentMethod', () => {
  for (const [label, payment] of [
    ['an open payment', {}],
    ['a started attempt', { interfaceId: 'psp-a' }],
    [
      'a paid attempt',
      {
        interfaceId: 'psp-a',
        transactions: [{ type: 'Charge', state: 'Success' }],
      },
    ],
  ] as const) {
    it(`keeps ${label} when the same method is chosen again`, async () => {
      const { service, cartService, createPayment } = createService(
        cart([{ method: 'invoice', ...payment } as Payment])
      )

      await service.setPaymentMethod('cart-1', request)

      assert.equal(createPayment.mock.callCount(), 0)
      assert.equal(cartService.updateCartWithActions.mock.callCount(), 0)
      assert.equal(cartService.mapCart.mock.callCount(), 1)
    })
  }

  it('goes by the latest payment, after a started attempt of another method', async () => {
    const { service, cartService, createPayment } = createService(
      cart([{ method: 'card', interfaceId: 'psp-a' }, { method: 'invoice' }])
    )

    await service.setPaymentMethod('cart-1', request)

    assert.equal(createPayment.mock.callCount(), 0)
    assert.equal(cartService.updateCartWithActions.mock.callCount(), 0)
  })

  it('replaces an open payment of the same method from another provider', async () => {
    const { service, cartService } = createService(
      cart([{ method: 'invoice' }])
    )

    await service.setPaymentMethod('cart-1', { ...request, provider: 'other' })

    assert.ok(
      calledWith(
        cartService.updateCartWithActions,
        'cart-1',
        [
          {
            action: 'removePayment',
            payment: { typeId: 'payment', id: 'pay-1' },
          },
          addNew,
        ],
        false,
        undefined,
        { version: 7, remembered: true }
      )
    )
  })

  it('replaces an open payment of another method', async () => {
    const { service, cartService } = createService(cart([{ method: 'card' }]))

    await service.setPaymentMethod('cart-1', request)

    assert.ok(
      calledWith(
        cartService.updateCartWithActions,
        'cart-1',
        [
          {
            action: 'removePayment',
            payment: { typeId: 'payment', id: 'pay-1' },
          },
          addNew,
        ],
        false,
        undefined,
        { version: 7, remembered: true }
      )
    )
  })

  it('keeps a started attempt when another method is chosen: the new payment comes after it', async () => {
    const { service, cartService } = createService(
      cart([{ method: 'card', interfaceId: 'psp-a' }])
    )

    await service.setPaymentMethod('cart-1', request)

    assert.ok(
      calledWith(
        cartService.updateCartWithActions,
        'cart-1',
        [addNew],
        false,
        undefined,
        { version: 7, remembered: true }
      )
    )
  })

  it('adds a payment at the cart total to a cart without one', async () => {
    const { service, cartService, createPayment } = createService(cart([]))

    await service.setPaymentMethod('cart-1', request)

    assert.partialDeepStrictEqual(createPayment.mock.calls[0]?.arguments, [
      { body: { amountPlanned: money(2000) } },
    ])
    assert.ok(
      calledWith(
        cartService.updateCartWithActions,
        'cart-1',
        [addNew],
        false,
        undefined,
        { version: 7, remembered: true }
      )
    )
  })
})

describe('CommercetoolsCartPaymentService startPayment', () => {
  const amount = {
    regularPriceInCents: 3000,
    discountedPriceInCents: 2500,
    currency: 'EUR',
    fractionDigits: 2,
  }

  it('makes the open method-choice payment the first attempt: the provider id and the amount it starts at', async () => {
    const { service, serverUpdatePayment, serverCreatePayment, cartService } =
      createService(cart([{ method: 'invoice' }]))

    await service.startPayment('cart-1', {
      id: 'psp-1',
      amount,
      after: undefined,
    })

    assert.ok(
      calledWith(serverUpdatePayment, 'pay-1', {
        body: {
          version: 3,
          actions: [
            { action: 'setInterfaceId', interfaceId: 'psp-1' },
            { action: 'changeAmountPlanned', amount: money(2500) },
          ],
        },
      })
    )
    assert.equal(serverCreatePayment.mock.callCount(), 0)
    assert.equal(cartService.updateCartWithActions.mock.callCount(), 0)
  })

  for (const [label, owner, paymentOwner] of [
    [
      'customer',
      { customerId: 'cust-1' },
      { customer: { typeId: 'customer', id: 'cust-1' } },
    ],
    ['guest', { anonymousId: 'anon-1' }, { anonymousId: 'anon-1' }],
  ] as const) {
    it(`starts a later attempt on a payment of its own for the ${label}, keeping the earlier one`, async () => {
      const { service, serverUpdatePayment, serverCreatePayment, cartService } =
        createService(
          cart([{ method: 'invoice', interfaceId: 'psp-1' }], owner)
        )

      await service.startPayment('cart-1', {
        id: 'psp-2',
        amount,
        after: 'psp-1',
      })

      assert.ok(
        calledWith(serverCreatePayment, {
          body: {
            amountPlanned: money(2500),
            interfaceId: 'psp-2',
            paymentMethodInfo: { method: 'invoice', paymentInterface: 'psp' },
            ...paymentOwner,
          },
        })
      )
      // At the cart version read: a start racing this one is refused
      assert.ok(
        calledWith(
          cartService.updateCartWithActions,
          'cart-1',
          [addNew],
          false,
          7
        )
      )
      assert.equal(serverUpdatePayment.mock.callCount(), 0)
    })
  }

  it('starts on the latest payment: the one chosen after a started attempt', async () => {
    const { service, serverUpdatePayment, serverCreatePayment } = createService(
      cart([{ method: 'card', interfaceId: 'psp-a' }, { method: 'invoice' }])
    )

    await service.startPayment('cart-1', {
      id: 'psp-2',
      amount,
      after: 'psp-a',
    })

    assert.ok(
      calledWith(serverUpdatePayment, 'pay-2', {
        body: {
          version: 3,
          actions: [
            { action: 'setInterfaceId', interfaceId: 'psp-2' },
            { action: 'changeAmountPlanned', amount: money(2500) },
          ],
        },
      })
    )
    assert.equal(serverCreatePayment.mock.callCount(), 0)
  })

  const firstOrLater: [string, Payment[], string | undefined][] = [
    ['the first', [{ method: 'invoice' }], undefined],
    ['a later', [{ method: 'invoice', interfaceId: 'psp-1' }], 'psp-1'],
  ]
  /** The service whose writes all fail with `error`. */
  const failing = (payments: Payment[], error: Error) => {
    const created = createService(cart(payments))
    const fail = async (): Promise<unknown> => {
      throw error
    }
    created.serverUpdatePayment.mock.mockImplementation(fail)
    created.cartService.updateCartWithActions.mock.mockImplementation(fail)
    return created.service
  }

  for (const [label, payments, after] of firstOrLater) {
    it(`refuses ${label} attempt another start won meanwhile with 409`, async () => {
      const conflict = Object.assign(new Error('version'), { statusCode: 409 })
      const service = failing(payments, conflict)

      await assert.rejects(
        service.startPayment('cart-1', { id: 'psp-2', amount, after }),
        ConflictException
      )
    })

    it(`keeps any other refusal of ${label} attempt as it is, not a conflict`, async () => {
      const unavailable = Object.assign(new Error('down'), { statusCode: 503 })
      const service = failing(payments, unavailable)

      await assert.rejects(
        service.startPayment('cart-1', { id: 'psp-2', amount, after }),
        (error) => error === unavailable
      )
    })
  }

  for (const [label, payments, after] of [
    ['none', [{ method: 'invoice', interfaceId: 'psp-1' }], undefined],
    [
      'an earlier one',
      [
        { method: 'invoice', interfaceId: 'psp-1' },
        { method: 'invoice', interfaceId: 'psp-2' },
      ],
      'psp-1',
    ],
  ] as [string, Payment[], string | undefined][]) {
    it(`refuses with 409 a start checked when the latest attempt was ${label}, and writes nothing`, async () => {
      const { service, serverUpdatePayment, serverCreatePayment, cartService } =
        createService(cart(payments))

      await assert.rejects(
        service.startPayment('cart-1', { id: 'psp-3', amount, after }),
        ConflictException
      )
      assert.equal(serverUpdatePayment.mock.callCount(), 0)
      assert.equal(serverCreatePayment.mock.callCount(), 0)
      assert.equal(cartService.updateCartWithActions.mock.callCount(), 0)
    })
  }

  it('refuses a cart with no payment method chosen', async () => {
    const { service, serverCreatePayment } = createService(cart([]))

    await assert.rejects(
      service.startPayment('cart-1', { id: 'psp-1', amount, after: undefined }),
      { status: 400 }
    )
    assert.equal(serverCreatePayment.mock.callCount(), 0)
  })
})

describe('CommercetoolsCartPaymentService getPaymentAttempts', () => {
  it('reads each started payment as an attempt by its provider id, in the order started; refund due only by the mark the shop sets', async () => {
    const { service } = createService(
      cart([
        { method: 'invoice', interfaceId: 'psp-a' },
        {
          method: 'invoice',
          interfaceId: 'psp-b',
          transactions: [{ type: 'Charge', state: 'Failure' }],
        },
        {
          method: 'invoice',
          interfaceId: 'psp-c',
          transactions: [{ type: 'Authorization', state: 'Success' }],
        },
        {
          method: 'invoice',
          interfaceId: 'psp-d',
          transactions: [
            { type: 'Charge', state: 'Success' },
            { type: 'Refund', state: 'Initial', interactionId: 'psp-d' },
          ],
        },
        {
          method: 'invoice',
          interfaceId: 'psp-e',
          transactions: [
            { type: 'Authorization', state: 'Success' },
            {
              type: 'CancelAuthorization',
              state: 'Initial',
              interactionId: 'psp-e',
            },
          ],
        },
        {
          method: 'invoice',
          interfaceId: 'psp-f',
          transactions: [
            { type: 'Charge', state: 'Success' },
            { type: 'Refund', state: 'Success', interactionId: 'refund-77' },
          ],
        },
        { method: 'invoice' },
      ])
    )

    assert.deepEqual(await service.getPaymentAttempts('cart-1'), [
      { id: 'psp-a', state: 'started' },
      { id: 'psp-b', state: 'started' },
      { id: 'psp-c', state: 'paid' },
      { id: 'psp-d', state: 'refundDue' },
      { id: 'psp-e', state: 'refundDue' },
      { id: 'psp-f', state: 'paid' },
    ])
  })
})
