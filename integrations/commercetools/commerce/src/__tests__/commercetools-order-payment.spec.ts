import {
  BadRequestException,
  ConflictException,
  HttpStatus,
} from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import { CartPaymentService, OrderService } from '..'

type Payment = NonNullable<
  NonNullable<CartResponse['paymentInfo']>['payments']
>[number]

const EUR = (centAmount: number) => ({ centAmount, currencyCode: 'EUR' })

function cart(payment?: Payment, total = 1000): CartResponse {
  return {
    id: 'cart-1',
    version: 7,
    currency: 'EUR',
    grandTotal: { regularPriceInCents: total, currency: 'EUR' },
    paymentInfo: payment ? { payments: [payment] } : undefined,
  } as CartResponse
}

function demoPayment(
  transactions: Payment['transactions'] = [],
  { id = 'payment-1', planned = 1000, paymentInterface = 'mocked' } = {}
): Payment {
  return {
    typeId: 'payment',
    id,
    version: 3,
    paymentMethodInfo: { method: 'invoice', paymentInterface },
    amountPlanned: EUR(planned),
    transactions,
  }
}

const authorized = (amount: number, type = 'Authorization') => ({
  id: `t-${type}`,
  type,
  state: 'Success',
  amount: EUR(amount),
})

function createClient() {
  const createOrder = jest.fn().mockReturnValue({
    execute: jest.fn().mockRejectedValue(new Error('stop after create')),
  })
  const updatePayment = jest.fn().mockReturnValue({
    execute: jest.fn().mockResolvedValue({}),
  })
  const createPayment = jest.fn().mockReturnValue({
    execute: jest.fn().mockResolvedValue({ body: { id: 'payment-2' } }),
  })
  const changeAmountPlanned = jest.fn().mockReturnValue({
    execute: jest.fn().mockResolvedValue({}),
  })
  const client = {
    me: () => ({
      orders: () => ({ post: createOrder }),
      payments: () => ({
        post: createPayment,
        withId: () => ({ post: changeAmountPlanned }),
      }),
    }),
  }
  const authorizedPaymentId = jest.fn()
  const serverClient = {
    payments: () => ({
      withId: ({ ID }: { ID: string }) => {
        authorizedPaymentId(ID)
        return { post: updatePayment }
      },
    }),
  }
  return {
    userClientService: { getClient: async () => client },
    serverClientService: { getClient: () => serverClient },
    createOrder,
    updatePayment,
    createPayment,
    changeAmountPlanned,
    authorizedPaymentId,
  }
}

describe('CommercetoolsOrderService.createOrder payment guard', () => {
  function createService(cartResponse: CartResponse) {
    const { userClientService, createOrder } = createClient()
    const cartService = { getCart: jest.fn().mockResolvedValue(cartResponse) }
    const service = new OrderService(
      userClientService as never,
      { getCurrentLanguage: () => 'en-US' } as never,
      cartService as never
    )
    return { service, createOrder }
  }

  it.each([
    ['no payment', cart()],
    ['a payment without transactions', cart(demoPayment())],
    [
      'a pending authorization',
      cart(
        demoPayment([
          {
            id: 't',
            type: 'Authorization',
            state: 'Pending',
            amount: EUR(1000),
          },
        ])
      ),
    ],
    [
      'an authorization below the cart total',
      cart(
        demoPayment([
          {
            id: 't',
            type: 'Authorization',
            state: 'Success',
            amount: EUR(900),
          },
        ])
      ),
    ],
    [
      'an authorization in another currency',
      cart(
        demoPayment([
          {
            id: 't',
            type: 'Authorization',
            state: 'Success',
            amount: { centAmount: 1000, currencyCode: 'USD' },
          },
        ])
      ),
    ],
    [
      'a cancelled authorization',
      cart(
        demoPayment([
          {
            id: 't',
            type: 'Authorization',
            state: 'Success',
            amount: EUR(1000),
          },
          {
            id: 'c',
            type: 'CancelAuthorization',
            state: 'Success',
            amount: EUR(1000),
          },
        ])
      ),
    ],
  ])('refuses a cart with %s', async (_, cartResponse) => {
    const { service, createOrder } = createService(cartResponse)

    await expect(
      service.createOrder({ cartId: 'cart-1' })
    ).rejects.toMatchObject({ status: HttpStatus.PAYMENT_REQUIRED })
    expect(createOrder).not.toHaveBeenCalled()
  })

  it('orders an authorized cart at the version it checked', async () => {
    const { service, createOrder } = createService(
      cart(
        demoPayment([
          {
            id: 't',
            type: 'Authorization',
            state: 'Success',
            amount: EUR(1000),
          },
        ])
      )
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
  /** Each getCart call returns the next cart; the last one repeats. */
  function createService(...carts: CartResponse[]) {
    const clients = createClient()
    const getCart = jest.fn()
    for (const cartResponse of carts) {
      getCart.mockResolvedValueOnce(cartResponse)
    }
    getCart.mockResolvedValue(carts.at(-1))
    const cartService = { getCart, updateCartWithActions: jest.fn() }
    const service = new CartPaymentService(
      clients.userClientService as never,
      cartService as never,
      { getCurrentLanguage: () => 'en-US' } as never,
      clients.serverClientService as never
    )
    return { service, cartService, ...clients }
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

  it('adds a successful authorization of the cart total with the server client', async () => {
    const { service, updatePayment } = createService(cart(demoPayment()))

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    expect(updatePayment).toHaveBeenCalledWith(authorizationOf(1000))
  })

  it('syncs a stale planned amount before authorizing', async () => {
    const stale = cart(demoPayment([], { planned: 1000 }), 1200)
    const synced = cart(demoPayment([], { planned: 1200 }), 1200)
    const { service, changeAmountPlanned, updatePayment } = createService(
      stale,
      synced
    )

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    expect(changeAmountPlanned).toHaveBeenCalledTimes(1)
    expect(updatePayment).toHaveBeenCalledWith(authorizationOf(1200))
  })

  it('replaces an authorization that no longer covers the cart', async () => {
    const shortPaid = cart(demoPayment([authorized(1000)]), 1500)
    const replaced = cart(
      demoPayment([], { id: 'payment-2', planned: 1500 }),
      1500
    )
    const {
      service,
      cartService,
      createPayment,
      updatePayment,
      authorizedPaymentId,
    } = createService(shortPaid, replaced)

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

  it('keeps a charged payment that no longer matches the cart', async () => {
    const { service, createPayment } = createService(
      cart(demoPayment([authorized(1000, 'Charge')]), 1500)
    )

    await expect(
      service.recordPaymentAuthorization('cart-1', 'mocked')
    ).rejects.toThrow('cannot be updated')
    expect(createPayment).not.toHaveBeenCalled()
  })

  it("keeps another provider's authorization that no longer matches the cart", async () => {
    const { service, createPayment } = createService(
      cart(
        demoPayment([authorized(1000)], { paymentInterface: 'mollie' }),
        1500
      )
    )

    await expect(
      service.verifyAndUpdatePaymentAmounts('cart-1')
    ).rejects.toThrow('cannot be updated')
    expect(createPayment).not.toHaveBeenCalled()
  })

  it('keeps the first authorization on a repeated confirmation', async () => {
    const { service, updatePayment } = createService(
      cart(demoPayment([authorized(1000)]))
    )

    await service.recordPaymentAuthorization('cart-1', 'mocked')

    expect(updatePayment).not.toHaveBeenCalled()
  })

  it('accepts a parallel confirmation that got there first', async () => {
    const unpaid = cart(demoPayment())
    const { service, updatePayment } = createService(
      unpaid,
      unpaid,
      cart(demoPayment([authorized(1000)]))
    )
    updatePayment.mockReturnValue({
      execute: jest.fn().mockRejectedValue({ statusCode: 409 }),
    })

    await expect(
      service.recordPaymentAuthorization('cart-1', 'mocked')
    ).resolves.toBeUndefined()
  })

  it('refuses a payment made through another interface', async () => {
    const { service, updatePayment } = createService(cart(demoPayment()))

    await expect(
      service.recordPaymentAuthorization('cart-1', 'mollie')
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(updatePayment).not.toHaveBeenCalled()
  })
})

describe('CommercetoolsCartPaymentService.setPaymentMethod on a processed payment', () => {
  const prepayment = {
    paymentMethodId: 'bank-transfer',
    paymentInterface: 'mocked',
    paymentMethodName: 'Prepayment',
  }

  function createService(cartResponse: CartResponse) {
    const clients = createClient()
    const cartService = {
      getCart: jest.fn().mockResolvedValue(cartResponse),
      updateCartWithActions: jest.fn(),
    }
    const service = new CartPaymentService(
      clients.userClientService as never,
      cartService as never,
      { getCurrentLanguage: () => 'en-US' } as never,
      clients.serverClientService as never
    )
    return { service, cartService, createPayment: clients.createPayment }
  }

  it('replaces a demo authorization with the newly chosen method', async () => {
    const { service, cartService } = createService(
      cart(demoPayment([authorized(1000)]))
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
    ['a charged demo payment', demoPayment([authorized(1000, 'Charge')])],
    [
      "another provider's authorization",
      demoPayment([authorized(1000)], { paymentInterface: 'mollie' }),
    ],
  ])('refuses to replace %s with 409', async (_, payment) => {
    const { service, createPayment } = createService(cart(payment))

    await expect(
      service.setPaymentMethod('cart-1', prepayment)
    ).rejects.toBeInstanceOf(ConflictException)
    expect(createPayment).not.toHaveBeenCalled()
  })
})
