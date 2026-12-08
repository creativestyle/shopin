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
    totalPrice: money(2000),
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
          amountPlanned: money(2000),
          transactions: payment.transactions?.map((t, i) => ({
            id: `tx-${i}`,
            amount: money(2000),
            ...t,
          })),
        },
      })),
    },
  }
}

/** The shopper's client reads the cart and makes the method-choice payment; the project API makes attempts. */
function createService(body: unknown) {
  const createPayment = jest.fn().mockResolvedValue({ body: { id: 'pay-9' } })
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
  const serverCreatePayment = jest
    .fn()
    .mockResolvedValue({ body: { id: 'pay-9' } })
  const serverUpdatePayment = jest.fn().mockResolvedValue({ body: {} })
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
  const cartService = { updateCartWithActions: jest.fn().mockResolvedValue({}) }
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
  it.each([
    ['an open payment', {}],
    ['a started attempt', { interfaceId: 'psp-a' }],
    [
      'a paid attempt',
      {
        interfaceId: 'psp-a',
        transactions: [{ type: 'Charge', state: 'Success' }],
      },
    ],
  ])('keeps %s when the same method is chosen again', async (_, payment) => {
    const { service, cartService, createPayment } = createService(
      cart([{ method: 'invoice', ...payment }])
    )

    await service.setPaymentMethod('cart-1', request)

    expect(createPayment).not.toHaveBeenCalled()
    expect(cartService.updateCartWithActions).not.toHaveBeenCalled()
  })

  it('goes by the latest payment, after a started attempt of another method', async () => {
    const { service, cartService, createPayment } = createService(
      cart([{ method: 'card', interfaceId: 'psp-a' }, { method: 'invoice' }])
    )

    await service.setPaymentMethod('cart-1', request)

    expect(createPayment).not.toHaveBeenCalled()
    expect(cartService.updateCartWithActions).not.toHaveBeenCalled()
  })

  it('replaces an open payment of another method', async () => {
    const { service, cartService } = createService(cart([{ method: 'card' }]))

    await service.setPaymentMethod('cart-1', request)

    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      { action: 'removePayment', payment: { typeId: 'payment', id: 'pay-1' } },
      addNew,
    ])
  })

  it('keeps a started attempt when another method is chosen: the new payment comes after it', async () => {
    const { service, cartService } = createService(
      cart([{ method: 'card', interfaceId: 'psp-a' }])
    )

    await service.setPaymentMethod('cart-1', request)

    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      addNew,
    ])
  })

  it('adds a payment at the cart total to a cart without one', async () => {
    const { service, cartService, createPayment } = createService(cart([]))

    await service.setPaymentMethod('cart-1', request)

    expect(createPayment).toHaveBeenCalledWith({
      body: expect.objectContaining({ amountPlanned: money(2000) }),
    })
    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      addNew,
    ])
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

    expect(serverUpdatePayment).toHaveBeenCalledWith('pay-1', {
      body: {
        version: 3,
        actions: [
          { action: 'setInterfaceId', interfaceId: 'psp-1' },
          { action: 'changeAmountPlanned', amount: money(2500) },
        ],
      },
    })
    expect(serverCreatePayment).not.toHaveBeenCalled()
    expect(cartService.updateCartWithActions).not.toHaveBeenCalled()
  })

  it.each([
    [
      'customer',
      { customerId: 'cust-1' },
      { customer: { typeId: 'customer', id: 'cust-1' } },
    ],
    ['guest', { anonymousId: 'anon-1' }, { anonymousId: 'anon-1' }],
  ])(
    'starts a later attempt on a payment of its own for the %s, keeping the earlier one',
    async (_, owner, paymentOwner) => {
      const { service, serverUpdatePayment, serverCreatePayment, cartService } =
        createService(
          cart([{ method: 'invoice', interfaceId: 'psp-1' }], owner)
        )

      await service.startPayment('cart-1', {
        id: 'psp-2',
        amount,
        after: 'psp-1',
      })

      expect(serverCreatePayment).toHaveBeenCalledWith({
        body: {
          amountPlanned: money(2500),
          interfaceId: 'psp-2',
          paymentMethodInfo: { method: 'invoice', paymentInterface: 'psp' },
          ...paymentOwner,
        },
      })
      // At the cart version read: a start racing this one is refused
      expect(cartService.updateCartWithActions).toHaveBeenCalledWith(
        'cart-1',
        [addNew],
        false,
        7
      )
      expect(serverUpdatePayment).not.toHaveBeenCalled()
    }
  )

  it('starts on the latest payment: the one chosen after a started attempt', async () => {
    const { service, serverUpdatePayment, serverCreatePayment } = createService(
      cart([{ method: 'card', interfaceId: 'psp-a' }, { method: 'invoice' }])
    )

    await service.startPayment('cart-1', {
      id: 'psp-2',
      amount,
      after: 'psp-a',
    })

    expect(serverUpdatePayment).toHaveBeenCalledWith('pay-2', {
      body: {
        version: 3,
        actions: [
          { action: 'setInterfaceId', interfaceId: 'psp-2' },
          { action: 'changeAmountPlanned', amount: money(2500) },
        ],
      },
    })
    expect(serverCreatePayment).not.toHaveBeenCalled()
  })

  it.each([
    ['the first', [{ method: 'invoice' }], undefined],
    ['a later', [{ method: 'invoice', interfaceId: 'psp-1' }], 'psp-1'],
  ])(
    'refuses %s attempt another start won meanwhile with 409',
    async (_, payments, after) => {
      const { service, serverUpdatePayment, cartService } = createService(
        cart(payments)
      )
      const conflict = Object.assign(new Error('version'), { statusCode: 409 })
      serverUpdatePayment.mockRejectedValue(conflict)
      cartService.updateCartWithActions.mockRejectedValue(conflict)

      await expect(
        service.startPayment('cart-1', { id: 'psp-2', amount, after })
      ).rejects.toBeInstanceOf(ConflictException)
    }
  )

  it.each([
    ['the first', [{ method: 'invoice' }], undefined],
    ['a later', [{ method: 'invoice', interfaceId: 'psp-1' }], 'psp-1'],
  ])(
    'keeps any other refusal of %s attempt as it is, not a conflict',
    async (_, payments, after) => {
      const { service, serverUpdatePayment, cartService } = createService(
        cart(payments)
      )
      const unavailable = Object.assign(new Error('down'), { statusCode: 503 })
      serverUpdatePayment.mockRejectedValue(unavailable)
      cartService.updateCartWithActions.mockRejectedValue(unavailable)

      await expect(
        service.startPayment('cart-1', { id: 'psp-2', amount, after })
      ).rejects.toBe(unavailable)
    }
  )

  it.each([
    ['none', [{ method: 'invoice', interfaceId: 'psp-1' }], undefined],
    [
      'an earlier one',
      [
        { method: 'invoice', interfaceId: 'psp-1' },
        { method: 'invoice', interfaceId: 'psp-2' },
      ],
      'psp-1',
    ],
  ])(
    'refuses with 409 a start checked when the latest attempt was %s, and writes nothing',
    async (_, payments, after) => {
      const { service, serverUpdatePayment, serverCreatePayment, cartService } =
        createService(cart(payments))

      await expect(
        service.startPayment('cart-1', { id: 'psp-3', amount, after })
      ).rejects.toBeInstanceOf(ConflictException)
      expect(serverUpdatePayment).not.toHaveBeenCalled()
      expect(serverCreatePayment).not.toHaveBeenCalled()
      expect(cartService.updateCartWithActions).not.toHaveBeenCalled()
    }
  )

  it('refuses a cart with no payment method chosen', async () => {
    const { service, serverCreatePayment } = createService(cart([]))

    await expect(
      service.startPayment('cart-1', { id: 'psp-1', amount, after: undefined })
    ).rejects.toMatchObject({ status: 400 })
    expect(serverCreatePayment).not.toHaveBeenCalled()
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

    expect(await service.getPaymentAttempts('cart-1')).toEqual([
      { id: 'psp-a', state: 'started' },
      { id: 'psp-b', state: 'started' },
      { id: 'psp-c', state: 'paid' },
      { id: 'psp-d', state: 'refundDue' },
      { id: 'psp-e', state: 'refundDue' },
      { id: 'psp-f', state: 'paid' },
    ])
  })
})
