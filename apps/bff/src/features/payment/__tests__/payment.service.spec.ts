import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { DEMO_PAYMENT_PROVIDER } from '@core/contracts/cart/payment-method'
import type {
  GetCartOptions,
  PaymentAttempt,
} from '@core/contracts/core/data-source-interfaces'
import {
  CartVersionConflictError,
  type CartResponse,
} from '@core/contracts/cart/cart'
import { FrontendSafeException } from '../../../common/errors/frontend-safe.exception'
import { PaymentService } from '../payment.service'

const amount = { regularPriceInCents: 1000, currency: 'EUR', fractionDigits: 2 }
const order = { id: 'order-1' }

beforeAll(() => Logger.overrideLogger(false))

function createService() {
  const paymentService = {
    getPaymentResult: jest.fn<
      Promise<{ cartId: string; amount: typeof amount; status: string }>,
      [paymentId: string]
    >(async () => ({
      cartId: 'cart-1',
      amount,
      status: 'paid',
    })),
    createPayment: jest.fn(async () => ({
      paymentId: 'pay-9',
      paymentLink: 'https://psp.example/pay-9',
    })),
    cancelPayment: jest.fn<Promise<boolean>, [paymentId: string]>(
      async () => true
    ),
    getPaymentMethods: jest.fn(async () => ({
      paymentMethods: [{ id: 'invoice', provider: DEMO_PAYMENT_PROVIDER }],
    })),
  }
  const paidOrderService = {
    findOrder: jest.fn(
      async () => null as { order: typeof order; paymentId?: string } | null
    ),
    createOrder: jest.fn<
      Promise<typeof order | null>,
      [cartId: string, payment: { id: string }]
    >(async () => order),
    markRefundDue: jest.fn(async () => undefined),
  }
  const cartPaymentService = {
    setPaymentMethod: jest.fn(),
    getPaymentAttempts: jest.fn(async () => [] as PaymentAttempt[]),
    startPayment: jest.fn(),
  }
  const orderService = { forgetOwnCart: jest.fn() }
  const notifier = { remember: jest.fn() }
  const cartService = {
    getCart: jest.fn<Promise<CartResponse | null>, [GetCartOptions?]>(
      async () => ({ id: 'cart-1', grandTotal: amount }) as CartResponse
    ),
    getOrCreateCartId: async () => 'cart-1',
  }
  const service = new PaymentService(
    {
      getServices: () => ({
        paymentService,
        paidOrderService,
        cartPaymentService,
      }),
      getCapabilities: () => ({ selection: 'mock_none_mock_mock_mock' }),
    } as never,
    cartService as never,
    orderService as never,
    { setCookie: jest.fn(), createCookieOptions: jest.fn() } as never,
    { getOrThrow: () => 'key' } as never,
    notifier as never
  )
  return {
    service,
    paymentService,
    paidOrderService,
    orderService,
    cartPaymentService,
    cartService,
    notifier,
  }
}

describe('PaymentService.settle', () => {
  afterEach(() => jest.restoreAllMocks())

  it('orders the cart for the amount the payment integration says was paid', async () => {
    const { service, paidOrderService } = createService()

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledWith('cart-1', {
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(paidOrderService.markRefundDue).not.toHaveBeenCalled()
  })

  it('orders nothing for a second payment of an ordered cart, and logs it for a refund', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.findOrder.mockResolvedValue({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-2')).toEqual({ status: 'unordered' })
    expect(paidOrderService.createOrder).not.toHaveBeenCalled()
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith('cart-1', {
      id: 'pay-2',
      amount,
      status: 'paid',
    })
    expect(logged).toHaveBeenCalledWith(
      { paymentId: 'pay-2', cartId: 'cart-1', amount },
      expect.any(String)
    )
  })

  it('orders nothing for a payment of a cart whose order recorded no payment, and logs it for a refund', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.findOrder.mockResolvedValue({ order })

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith('cart-1', {
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(paidOrderService.createOrder).not.toHaveBeenCalled()
    expect(logged).toHaveBeenCalledWith(
      { paymentId: 'pay-1', cartId: 'cart-1', amount },
      expect.any(String)
    )
  })

  it('ends the same payment arriving twice (return, then notification) in its one order', async () => {
    const { service, paidOrderService } = createService()
    const orders: { order: typeof order; paymentId: string }[] = []
    paidOrderService.findOrder.mockImplementation(async () => orders[0] ?? null)
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockImplementation(
      async (_cartId: string, payment: { id: string }) => {
        orders.push({ order, paymentId: payment.id })
        return order
      }
    )

    expect(await service.settle('pay-1', { status: 'paid' })).toEqual({
      status: 'paid',
      order,
    })
    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(1)
    expect(logged).not.toHaveBeenCalled()
  })

  it('orders nothing when another payment ordered the cart meanwhile (409), and logs it for a refund', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockRejectedValue(new ConflictException())
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order, paymentId: 'pay-2' })

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith('cart-1', {
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(1)
    expect(logged).toHaveBeenCalledWith(
      { paymentId: 'pay-1', cartId: 'cart-1', amount },
      expect.any(String)
    )
  })

  it('creates nothing when the cart total is not the amount paid, and marks the payment refund due', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ id: 'pay-1' })
    )
  })

  it('shows the order this payment made when a refusal came after it, and marks nothing', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(
      new UnprocessableEntityException()
    )
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.markRefundDue).not.toHaveBeenCalled()
  })

  it('marks before it logs: a mark that fails is left, unlogged, for the next return or notification', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.markRefundDue.mockRejectedValue(
      new ServiceUnavailableException()
    )

    await expect(service.settle('pay-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException
    )
    expect(logged).not.toHaveBeenCalled()
    // only a conflict is marked once more
    expect(paidOrderService.markRefundDue).toHaveBeenCalledTimes(1)
  })

  it('marks once more when a return and a notification of the payment marked it at once (409)', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.markRefundDue.mockRejectedValueOnce(
      new ConflictException()
    )

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledTimes(2)
    expect(paidOrderService.markRefundDue).toHaveBeenNthCalledWith(
      2,
      'cart-1',
      { id: 'pay-1', amount, status: 'paid' }
    )
  })

  it('says paid but not ordered when the commerce integration refuses the order (422), and logs it for a refund', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockRejectedValue(
      new UnprocessableEntityException()
    )

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(1)
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith('cart-1', {
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-1', amount }),
      expect.any(String)
    )
  })

  it('shows the order the other caller created when both settle at once', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(new ConflictException())
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
  })

  it('tries once more when the cart was written to between check and order', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValueOnce(new ConflictException())

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(2)
  })

  it('says paid but not ordered when the cart keeps changing between check and order', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(new ConflictException())

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith('cart-1', {
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(2)
  })

  it('reads after an outage (503): the order it made is paid, and not created again', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(
      new ServiceUnavailableException()
    )
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(1)
    expect(paidOrderService.markRefundDue).not.toHaveBeenCalled()
  })

  it('reads after an outage (503): no order, so it is created exactly once more', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValueOnce(
      new ServiceUnavailableException()
    )

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(2)
  })

  it('lets a second outage through, unlogged, for the next return or notification', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockRejectedValue(
      new ServiceUnavailableException()
    )

    await expect(service.settle('pay-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException
    )
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(2)
    expect(paidOrderService.markRefundDue).not.toHaveBeenCalled()
    expect(logged).not.toHaveBeenCalled()
  })

  it('lets the outage through, creating nothing more, when the read after it fails', async () => {
    const { service, paidOrderService } = createService()
    const outage = new ServiceUnavailableException()
    paidOrderService.createOrder.mockRejectedValue(outage)
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('read failed'))

    await expect(service.settle('pay-1')).rejects.toBe(outage)
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(1)
    expect(paidOrderService.markRefundDue).not.toHaveBeenCalled()
  })

  it.each([
    ['pending', 'pending'],
    ['open', 'failed'],
    ['failed', 'failed'],
    ['cancelled', 'failed'],
  ])(
    'answers a payment the provider has as %s with %s, and orders or marks nothing',
    async (provider, status) => {
      const { service, paymentService, paidOrderService } = createService()
      paymentService.getPaymentResult.mockResolvedValue({
        cartId: 'cart-1',
        amount,
        status: provider,
      })

      expect(await service.settle('pay-1')).toEqual({ status })
      expect(paidOrderService.findOrder).not.toHaveBeenCalled()
      expect(paidOrderService.createOrder).not.toHaveBeenCalled()
      expect(paidOrderService.markRefundDue).not.toHaveBeenCalled()
    }
  )

  it('lets any other error through', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(new Error('down'))

    await expect(service.settle('pay-1')).rejects.toThrow('down')
  })
})

describe('PaymentService.setPaymentMethod', () => {
  const request = {
    paymentMethodId: 'invoice',
    provider: DEMO_PAYMENT_PROVIDER,
    paymentMethodName: 'Invoice',
  }

  it('sets a payment method the provider offers', async () => {
    const { service, cartPaymentService } = createService()

    await service.setPaymentMethod(request)

    expect(cartPaymentService.setPaymentMethod).toHaveBeenCalledWith(
      'cart-1',
      request
    )
  })

  it.each([
    ['a provider', { provider: 'mollie' }],
    ['a method', { paymentMethodId: 'credit-card' }],
  ])('refuses %s the provider does not offer', async (_, change) => {
    const { service, cartPaymentService } = createService()

    await expect(
      service.setPaymentMethod({ ...request, ...change })
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(cartPaymentService.setPaymentMethod).not.toHaveBeenCalled()
  })
})

describe('PaymentService.initiatePayment', () => {
  afterEach(() => jest.restoreAllMocks())

  const providerSays =
    (states: Record<string, string>) => async (paymentId: string) => {
      if (!states[paymentId]) {
        throw new NotFoundException()
      }
      return { cartId: 'cart-1', amount, status: states[paymentId] }
    }

  it('starts the payment on the cart at its total, once the provider made it', async () => {
    const { service, paymentService, cartPaymentService } = createService()

    expect(await service.initiatePayment()).toEqual({
      paymentLink: 'https://psp.example/pay-9',
    })
    expect(cartPaymentService.startPayment).toHaveBeenCalledWith('cart-1', {
      id: 'pay-9',
      amount,
      after: undefined,
    })
    expect(
      paymentService.createPayment.mock.invocationCallOrder[0]
    ).toBeLessThan(cartPaymentService.startPayment.mock.invocationCallOrder[0]!)
  })

  it('refuses a code that stopped applying with its reason, after the attempts check, and starts nothing', async () => {
    const { service, paymentService, cartPaymentService, cartService } =
      createService()
    cartService.getCart.mockImplementation(
      async (options) =>
        ({
          id: 'cart-1',
          grandTotal: amount,
          discountCodes: options?.recalculate
            ? [
                {
                  id: 'dc-1',
                  code: 'OLD',
                  applied: false,
                  reason: 'outOfPeriod',
                },
              ]
            : [{ id: 'dc-1', code: 'OLD', applied: true }],
        }) as CartResponse
    )

    const error = await service.initiatePayment().catch((caught) => caught)

    expect(error).toBeInstanceOf(FrontendSafeException)
    expect(error.reason).toBe('outOfPeriod')
    expect(cartService.getCart).toHaveBeenLastCalledWith({
      withInventory: false,
      recalculate: true,
    })
    expect(
      cartPaymentService.getPaymentAttempts.mock.invocationCallOrder[0]
    ).toBeLessThan(cartService.getCart.mock.invocationCallOrder[1]!)
    expect(paymentService.createPayment).not.toHaveBeenCalled()
    expect(cartPaymentService.startPayment).not.toHaveBeenCalled()
  })

  it('pays the recalculated total when the code still applies', async () => {
    const { service, paymentService, cartPaymentService, cartService } =
      createService()
    const recalculated = { ...amount, regularPriceInCents: 999 }
    cartService.getCart.mockImplementation(
      async (options) =>
        ({
          id: 'cart-1',
          grandTotal: options?.recalculate ? recalculated : amount,
          discountCodes: [{ id: 'dc-1', code: 'SAVE10', applied: true }],
        }) as CartResponse
    )

    await service.initiatePayment()

    expect(paymentService.createPayment).toHaveBeenCalledWith({
      cartId: 'cart-1',
      amount: recalculated,
    })
    expect(cartPaymentService.startPayment).toHaveBeenCalledWith('cart-1', {
      id: 'pay-9',
      amount: recalculated,
      after: undefined,
    })
  })

  it('refuses a code with no reason as notApplicable', async () => {
    const { service, cartService } = createService()
    cartService.getCart.mockResolvedValue({
      id: 'cart-1',
      grandTotal: amount,
      discountCodes: [{ id: 'dc-1', code: 'OLD', applied: false }],
    } as CartResponse)

    await expect(service.initiatePayment()).rejects.toMatchObject({
      reason: 'notApplicable',
    })
  })

  it('answers 404 when the cart is gone by the recalculated read, and starts nothing', async () => {
    const { service, paymentService, cartService } = createService()
    cartService.getCart.mockImplementation(async (options) =>
      options?.recalculate
        ? null
        : ({ id: 'cart-1', grandTotal: amount } as CartResponse)
    )

    await expect(service.initiatePayment()).rejects.toBeInstanceOf(
      NotFoundException
    )
    expect(paymentService.createPayment).not.toHaveBeenCalled()
  })

  it('answers a write racing the recalculation with 503, never 409 (read as "order exists")', async () => {
    const { service, paymentService, cartService } = createService()
    cartService.getCart.mockImplementation(async (options) => {
      if (options?.recalculate) {
        throw new CartVersionConflictError()
      }
      return { id: 'cart-1', grandTotal: amount } as CartResponse
    })

    await expect(service.initiatePayment()).rejects.toMatchObject({
      status: 503,
    })
    expect(paymentService.createPayment).not.toHaveBeenCalled()
  })

  it('refuses with 423 while the provider has an earlier payment pending, and starts nothing', async () => {
    const { service, paymentService, cartPaymentService, cartService } =
      createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'started' },
    ])
    paymentService.getPaymentResult.mockImplementation(
      providerSays({ 'pay-1': 'pending' })
    )

    await expect(service.initiatePayment()).rejects.toMatchObject({
      status: 423,
    })
    expect(cartService.getCart).not.toHaveBeenCalledWith(
      expect.objectContaining({ recalculate: true })
    )
    expect(paymentService.createPayment).not.toHaveBeenCalled()
    expect(cartPaymentService.startPayment).not.toHaveBeenCalled()
  })

  it.each<[string, PaymentAttempt, string]>([
    ['an attempt that paid', { id: 'pay-1', state: 'paid' }, 'paid'],
    ...['paid', 'authorized'].map(
      (status): [string, PaymentAttempt, string] => [
        `a started attempt the provider has as ${status}`,
        { id: 'pay-1', state: 'started' },
        status,
      ]
    ),
  ])(
    'settles %s first: the cart it ordered is gone (404), and nothing starts',
    async (_, attempt, status) => {
      const { service, paymentService, paidOrderService, cartPaymentService } =
        createService()
      cartPaymentService.getPaymentAttempts.mockResolvedValue([attempt])
      paymentService.getPaymentResult.mockImplementation(
        providerSays({ 'pay-1': status })
      )

      await expect(service.initiatePayment()).rejects.toBeInstanceOf(
        NotFoundException
      )
      expect(paidOrderService.createOrder).toHaveBeenCalledWith(
        'cart-1',
        expect.objectContaining({ id: 'pay-1' })
      )
      expect(paymentService.createPayment).not.toHaveBeenCalled()
    }
  )

  it('settles an earlier paid payment the cart can no longer take as refund due, then starts the next after it', async () => {
    const { service, paymentService, paidOrderService, cartPaymentService } =
      createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'paid' },
    ])
    paymentService.getPaymentResult.mockImplementation(
      providerSays({ 'pay-1': 'paid' })
    )
    paidOrderService.createOrder.mockResolvedValue(null)

    await service.initiatePayment()

    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ id: 'pay-1' })
    )
    expect(cartPaymentService.startPayment).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ id: 'pay-9', after: 'pay-1' })
    )
  })

  it('settles a started attempt the provider has as authorized but the cart can no longer take, then starts the next', async () => {
    const { service, paymentService, paidOrderService, cartPaymentService } =
      createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'started' },
    ])
    paymentService.getPaymentResult.mockImplementation(
      providerSays({ 'pay-1': 'authorized' })
    )
    paidOrderService.createOrder.mockResolvedValue(null)

    await service.initiatePayment()

    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ id: 'pay-1', status: 'authorized' })
    )
    expect(cartPaymentService.startPayment).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ after: 'pay-1' })
    )
  })

  it('refuses with 423 an attempt that paid but the provider no longer knows, and starts nothing', async () => {
    const { service, paymentService, cartPaymentService } = createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'paid' },
    ])
    paymentService.getPaymentResult.mockImplementation(providerSays({}))

    await expect(service.initiatePayment()).rejects.toMatchObject({
      status: 423,
    })
    expect(paymentService.createPayment).not.toHaveBeenCalled()
  })

  it('refuses with 423, and starts nothing, when settling an earlier paid payment fails', async () => {
    const { service, paymentService, paidOrderService, cartPaymentService } =
      createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'paid' },
    ])
    paymentService.getPaymentResult.mockImplementation(
      providerSays({ 'pay-1': 'paid' })
    )
    paidOrderService.createOrder.mockRejectedValue(new Error('down'))
    const logged = jest.spyOn(Logger.prototype, 'error')

    await expect(service.initiatePayment()).rejects.toMatchObject({
      status: 423,
    })
    expect(paymentService.createPayment).not.toHaveBeenCalled()
    expect(logged).toHaveBeenCalledWith(
      { paymentId: 'pay-1', error: expect.any(Error) },
      'Earlier payment not settled'
    )
  })

  it('starts nothing while the provider cannot say how an earlier payment stands', async () => {
    const { service, paymentService, cartPaymentService } = createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'started' },
    ])
    paymentService.getPaymentResult.mockRejectedValue(
      new ServiceUnavailableException()
    )

    await expect(service.initiatePayment()).rejects.toBeInstanceOf(
      ServiceUnavailableException
    )
    expect(paymentService.createPayment).not.toHaveBeenCalled()
    expect(cartPaymentService.startPayment).not.toHaveBeenCalled()
  })

  it('closes an open attempt (the shopper left the provider without paying) before it starts the next', async () => {
    const { service, paymentService, cartPaymentService } = createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'started' },
    ])
    paymentService.getPaymentResult.mockImplementation(
      providerSays({ 'pay-1': 'open' })
    )

    await service.initiatePayment()

    expect(paymentService.cancelPayment).toHaveBeenCalledWith('pay-1')
    expect(
      paymentService.cancelPayment.mock.invocationCallOrder[0]
    ).toBeLessThan(paymentService.createPayment.mock.invocationCallOrder[0]!)
  })

  it('refuses with 423, and starts nothing, when the provider will not close an open attempt (paid meanwhile)', async () => {
    const { service, paymentService, cartPaymentService } = createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'started' },
    ])
    paymentService.getPaymentResult.mockImplementation(
      providerSays({ 'pay-1': 'open' })
    )
    paymentService.cancelPayment.mockResolvedValue(false)

    await expect(service.initiatePayment()).rejects.toMatchObject({
      status: 423,
    })
    expect(paymentService.createPayment).not.toHaveBeenCalled()
  })

  it('answers a start that raced another (409) with 423, gives no payment link and closes the payment it made', async () => {
    const { service, paymentService, cartPaymentService, notifier } =
      createService()
    cartPaymentService.startPayment.mockRejectedValue(new ConflictException())
    paymentService.cancelPayment.mockRejectedValue(new Error('down'))

    await expect(service.initiatePayment()).rejects.toMatchObject({
      status: 423,
    })
    expect(paymentService.cancelPayment).toHaveBeenCalledWith('pay-9')
    expect(notifier.remember).not.toHaveBeenCalled()
  })

  it('keeps any other refusal of the start as it is (400), and closes the payment it made', async () => {
    const { service, paymentService, cartPaymentService } = createService()
    const refused = new BadRequestException('No payment method set for cart')
    cartPaymentService.startPayment.mockRejectedValue(refused)

    await expect(service.initiatePayment()).rejects.toBe(refused)
    expect(paymentService.cancelPayment).toHaveBeenCalledWith('pay-9')
  })

  it('goes on after an outage (503) of the start when the read shows the attempt recorded, and closes nothing', async () => {
    const { service, paymentService, cartPaymentService, notifier } =
      createService()
    cartPaymentService.startPayment.mockRejectedValue(
      new ServiceUnavailableException()
    )
    cartPaymentService.getPaymentAttempts
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pay-9', state: 'started' }])

    expect(await service.initiatePayment()).toEqual({
      paymentLink: 'https://psp.example/pay-9',
    })
    expect(cartPaymentService.startPayment).toHaveBeenCalledTimes(1)
    expect(paymentService.cancelPayment).not.toHaveBeenCalled()
    expect(notifier.remember).toHaveBeenCalledWith('pay-9', expect.any(String))
  })

  it.each([
    ['shows no attempt', async () => []],
    [
      'fails',
      async () => {
        throw new Error('read failed')
      },
    ],
  ])(
    'closes the payment and keeps the outage (503) of the start when the read %s',
    async (_, read) => {
      const { service, paymentService, cartPaymentService } = createService()
      const outage = new ServiceUnavailableException()
      cartPaymentService.startPayment.mockRejectedValue(outage)
      cartPaymentService.getPaymentAttempts
        .mockResolvedValueOnce([])
        .mockImplementationOnce(read)

      await expect(service.initiatePayment()).rejects.toBe(outage)
      expect(cartPaymentService.startPayment).toHaveBeenCalledTimes(1)
      expect(paymentService.cancelPayment).toHaveBeenCalledWith('pay-9')
    }
  )

  it('remembers the selection a payment started under, for its confirmation', async () => {
    const { service, notifier } = createService()

    await service.initiatePayment()

    expect(notifier.remember).toHaveBeenCalledWith(
      'pay-9',
      'mock_none_mock_mock_mock'
    )
  })

  it('starts another payment past attempts refund due, failed, cancelled, open or unknown to the provider', async () => {
    const { service, paymentService, cartPaymentService } = createService()
    cartPaymentService.getPaymentAttempts.mockResolvedValue([
      { id: 'pay-1', state: 'refundDue' },
      { id: 'pay-2', state: 'started' },
      { id: 'pay-3', state: 'started' },
      { id: 'pay-4', state: 'started' },
      { id: 'pay-5', state: 'started' },
    ])
    paymentService.getPaymentResult.mockImplementation(
      providerSays({ 'pay-2': 'failed', 'pay-3': 'cancelled', 'pay-4': 'open' })
    )

    await service.initiatePayment()

    expect(paymentService.getPaymentResult).not.toHaveBeenCalledWith('pay-1')
    expect(cartPaymentService.startPayment).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ after: 'pay-5' })
    )
  })
})
