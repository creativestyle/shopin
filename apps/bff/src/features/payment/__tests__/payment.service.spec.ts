import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common'
import {
  DEMO_PAYMENT_PROVIDER,
  type PaymentMethodsQuery,
} from '@core/contracts/cart/payment-method'
import type {
  GetCartOptions,
  PaymentAttempt,
} from '@core/contracts/core/data-source-interfaces'
import {
  CartVersionConflictError,
  type CartResponse,
} from '@core/contracts/cart/cart'
import { setDegradedMarker } from '@core/logger-config/request-record'
import { FrontendSafeException } from '../../../common/errors/frontend-safe.exception'
import { PaymentService } from '../payment.service'

const amount = { regularPriceInCents: 1000, currency: 'EUR', fractionDigits: 2 }
const order = { id: 'order-1' }
// The method the cart holds, as the payment step set it
const chosen = { method: 'invoice', provider: DEMO_PAYMENT_PROVIDER }
/** What payment asks, besides a method, of a cart that ships to one address. */
const shipped = {
  shippingAddress: { city: 'Berlin' },
  shippingInfo: { shippingMethodId: 'standard' },
}
/** A cart split over addresses, each with its own delivery method. */
const split = {
  shippingSplit: [
    {
      key: 'home',
      shippingInfo: shipped.shippingInfo,
      lines: [{ lineItemId: 'line-1', quantity: 1 }],
    },
  ],
}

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
    cancelOrRefundPayment: jest.fn<
      Promise<'cancelled' | 'refunded'>,
      [payment: { id: string; status: string }]
    >(async () => 'refunded'),
    getPaymentMethods: jest.fn<
      Promise<{ paymentMethods: object[] }>,
      [query: PaymentMethodsQuery]
    >(async () => ({
      paymentMethods: [
        {
          id: 'invoice',
          name: 'Invoice',
          method: 'invoice',
          provider: DEMO_PAYMENT_PROVIDER,
        },
      ],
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
    markRefunded: jest.fn<
      Promise<void>,
      [cartId: string, payment: { id: string }]
    >(async () => undefined),
  }
  const cartPaymentService = {
    setPaymentMethod: jest.fn(),
    getPaymentAttempts: jest.fn(async () => [] as PaymentAttempt[]),
    startPayment: jest.fn(),
  }
  const orderService = { forgetOwnCart: jest.fn() }
  const notifier = { remember: jest.fn() }
  const revalidator = {
    productsOrdered: jest.fn<Promise<void>, [order: unknown]>(
      async () => undefined
    ),
  }
  const cartService = {
    getCart: jest.fn<Promise<CartResponse | null>, [GetCartOptions?]>(
      async () =>
        ({
          id: 'cart-1',
          grandTotal: amount,
          lineItems: [],
          paymentInfo: chosen,
          ...shipped,
        }) as unknown as CartResponse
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
    notifier as never,
    revalidator as never
  )
  return {
    service,
    paymentService,
    paidOrderService,
    orderService,
    cartPaymentService,
    cartService,
    notifier,
    revalidator,
  }
}

describe('PaymentService.settle', () => {
  afterEach(() => jest.restoreAllMocks())

  it('orders the cart for the amount the payment integration says was paid', async () => {
    const { service, paidOrderService, paymentService } = createService()

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledWith('cart-1', {
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(paidOrderService.markRefundDue).not.toHaveBeenCalled()
    expect(paymentService.cancelOrRefundPayment).not.toHaveBeenCalled()
    expect(paidOrderService.markRefunded).not.toHaveBeenCalled()
  })

  it('has the storefront expire the product pages of its order on each paid answer, created or found, and of no other', async () => {
    const { service, paidOrderService, revalidator } = createService()

    await service.settle('pay-1')
    expect(revalidator.productsOrdered).toHaveBeenCalledWith(order)

    // found by the next return or notification: the answer that made it may have been lost
    revalidator.productsOrdered.mockClear()
    paidOrderService.findOrder.mockResolvedValue({ order, paymentId: 'pay-1' })
    await service.settle('pay-1')
    expect(revalidator.productsOrdered).toHaveBeenCalledWith(order)

    revalidator.productsOrdered.mockClear()
    await service.settle('pay-2')
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.findOrder.mockResolvedValue(null)
    await service.settle('pay-2')
    expect(revalidator.productsOrdered).not.toHaveBeenCalled()
  })

  it('records a payment it gave back on the attempt, after the payment integration answered', async () => {
    const { service, paidOrderService, paymentService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
    })
    expect(paidOrderService.markRefunded).toHaveBeenCalledWith('cart-1', {
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(
      paymentService.cancelOrRefundPayment.mock.invocationCallOrder[0]
    ).toBeLessThan(paidOrderService.markRefunded.mock.invocationCallOrder[0]!)
  })

  it('records nothing given back when the payment integration did not give it back', async () => {
    const { service, paidOrderService, paymentService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)
    paymentService.cancelOrRefundPayment.mockRejectedValue(
      new ServiceUnavailableException()
    )

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
      givenBack: false,
    })
    expect(paidOrderService.markRefunded).not.toHaveBeenCalled()
  })

  it.each([
    ['an outage (503)', new ServiceUnavailableException()],
    ['no answer', new Error('timeout')],
  ])(
    'says the payment is not given back yet after %s, so the provider is asked to notify again',
    async (_label, error) => {
      const { service, paidOrderService, paymentService } = createService()
      paidOrderService.createOrder.mockResolvedValue(null)
      paymentService.cancelOrRefundPayment.mockRejectedValue(error)

      expect(await service.settle('pay-1')).toEqual({
        status: 'unordered',
        refusal: { reason: 'cartChanged' },
        givenBack: false,
      })
    }
  )

  it.each([
    ['unknown to the provider (404)', new NotFoundException()],
    ['not paid or authorized (422)', new UnprocessableEntityException()],
  ])(
    'leaves a payment %s to an operator: asking again would not change the refusal',
    async (_label, error) => {
      const { service, paidOrderService, paymentService } = createService()
      paidOrderService.createOrder.mockResolvedValue(null)
      paymentService.cancelOrRefundPayment.mockRejectedValue(error)

      const settled = await service.settle('pay-1')

      expect(settled).toEqual({
        status: 'unordered',
        refusal: { reason: 'cartChanged' },
      })
      expect(settled).not.toHaveProperty('givenBack')
      expect(paidOrderService.markRefunded).not.toHaveBeenCalled()
    }
  )

  it('records once more after a conflict, as a return and a notification recording at once do', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.markRefunded.mockRejectedValueOnce(new ConflictException())

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
    })
    expect(paidOrderService.markRefunded).toHaveBeenCalledTimes(2)
  })

  it('a record that fails is logged and still answers unordered', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.markRefunded.mockRejectedValue(
      new ServiceUnavailableException()
    )

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
    })
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'pay-1',
        error: expect.any(ServiceUnavailableException),
      }),
      'Payment given back, not recorded'
    )
  })

  it('orders nothing for a second payment of an ordered cart, and refunds it', async () => {
    const { service, paidOrderService, paymentService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.findOrder.mockResolvedValue({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-2')).toEqual({
      status: 'unordered',
      refusal: { reason: 'alreadyOrdered' },
    })
    expect(paidOrderService.createOrder).not.toHaveBeenCalled()
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith('cart-1', {
      id: 'pay-2',
      amount,
      status: 'paid',
    })
    expect(paymentService.cancelOrRefundPayment).toHaveBeenCalledWith({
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

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'alreadyOrdered' },
    })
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

  it('never gives back a payment that ended in its order, however it got there', async () => {
    const { service, paidOrderService, paymentService } = createService()
    const settles = [
      // ordered now
      () => undefined,
      // found ordered by an earlier settle
      () =>
        paidOrderService.findOrder.mockResolvedValueOnce({
          order,
          paymentId: 'pay-1',
        }),
      // ordered by a settle racing a refusal
      () => {
        paidOrderService.createOrder.mockRejectedValueOnce(
          new UnprocessableEntityException()
        )
        paidOrderService.findOrder
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ order, paymentId: 'pay-1' })
      },
      // ordered by the call an outage lost
      () => {
        paidOrderService.createOrder.mockRejectedValueOnce(
          new ServiceUnavailableException()
        )
        paidOrderService.findOrder
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ order, paymentId: 'pay-1' })
      },
    ]
    for (const arrange of settles) {
      arrange()
      expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    }
    expect(paymentService.cancelOrRefundPayment).not.toHaveBeenCalled()
  })

  it('orders nothing when another payment ordered the cart meanwhile (409), and refunds it', async () => {
    const { service, paidOrderService, paymentService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockRejectedValue(new ConflictException())
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ order, paymentId: 'pay-2' })

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'alreadyOrdered' },
    })
    expect(paymentService.cancelOrRefundPayment).toHaveBeenCalledWith({
      id: 'pay-1',
      amount,
      status: 'paid',
    })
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

  it('creates nothing when the cart total is not the amount paid, and refunds the payment once marked refund due', async () => {
    const { service, paidOrderService, paymentService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
    })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ id: 'pay-1' })
    )
    expect(paymentService.cancelOrRefundPayment).toHaveBeenCalledWith({
      id: 'pay-1',
      amount,
      status: 'paid',
    })
    expect(
      paidOrderService.markRefundDue.mock.invocationCallOrder[0]
    ).toBeLessThan(
      paymentService.cancelOrRefundPayment.mock.invocationCallOrder[0]!
    )
  })

  it('a refund that fails is logged, still answers unordered, and is asked again by the next settle', async () => {
    const { service, paidOrderService, paymentService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder
      .mockResolvedValueOnce(null)
      // the attempt is refund due now
      .mockRejectedValue(new UnprocessableEntityException())
    paymentService.cancelOrRefundPayment.mockRejectedValueOnce(
      new ServiceUnavailableException()
    )

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
      givenBack: false,
    })
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'pay-1',
        error: expect.any(ServiceUnavailableException),
      }),
      expect.any(String)
    )
    expect(await service.settle('pay-1')).not.toHaveProperty('givenBack')
    expect(paymentService.cancelOrRefundPayment).toHaveBeenCalledTimes(2)
    expect(paymentService.cancelOrRefundPayment).toHaveBeenLastCalledWith({
      id: 'pay-1',
      amount,
      status: 'paid',
    })
  })

  it('gives back nothing, and answers its order, when a settle of the payment racing the mark ordered the cart', async () => {
    const { service, paidOrderService, paymentService, revalidator } =
      createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockRejectedValue(
      new UnprocessableEntityException()
    )
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledTimes(1)
    expect(paymentService.cancelOrRefundPayment).not.toHaveBeenCalled()
    expect(revalidator.productsOrdered).toHaveBeenCalledWith(order)
    // the mark stays on an ordered payment: for an operator to clear
    expect(logged).toHaveBeenCalledWith(
      { paymentId: 'pay-1', cartId: 'cart-1' },
      expect.any(String)
    )
  })

  it('gives back nothing while the read after the mark fails: left, unlogged, for the next return or notification', async () => {
    const { service, paidOrderService, paymentService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new ServiceUnavailableException())

    await expect(service.settle('pay-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException
    )
    expect(paymentService.cancelOrRefundPayment).not.toHaveBeenCalled()
    expect(logged).not.toHaveBeenCalled()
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

  it('marks before it logs or refunds: a mark that fails is left, unlogged, for the next return or notification', async () => {
    const { service, paidOrderService, paymentService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.markRefundDue.mockRejectedValue(
      new ServiceUnavailableException()
    )

    await expect(service.settle('pay-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException
    )
    expect(logged).not.toHaveBeenCalled()
    expect(paymentService.cancelOrRefundPayment).not.toHaveBeenCalled()
    // only a conflict is marked once more
    expect(paidOrderService.markRefundDue).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['refused (422)', [new UnprocessableEntityException()]],
    [
      'refused again after a 409',
      [new ConflictException(), new ConflictException()],
    ],
  ])(
    'logs the ids and rejects with 503 when the mark is %s, so the provider sends it again',
    async (_label, errors) => {
      const { service, paidOrderService, paymentService } = createService()
      const logged = jest.spyOn(Logger.prototype, 'error')
      paidOrderService.createOrder.mockResolvedValue(null)
      for (const error of errors) {
        paidOrderService.markRefundDue.mockRejectedValueOnce(error)
      }
      const refusal = errors[errors.length - 1]

      const rejected = await service.settle('pay-1').catch((e: unknown) => e)

      expect(rejected).toBeInstanceOf(ServiceUnavailableException)
      expect((rejected as Error).cause).toBe(refusal)
      expect(logged).toHaveBeenCalledTimes(1)
      expect(logged).toHaveBeenCalledWith(
        { paymentId: 'pay-1', cartId: 'cart-1', error: refusal },
        'Payment not marked for a refund'
      )
      expect(paymentService.cancelOrRefundPayment).not.toHaveBeenCalled()
    }
  )

  it('marks once more when a return and a notification of the payment marked it at once (409)', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.markRefundDue.mockRejectedValueOnce(
      new ConflictException()
    )

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
    })
    expect(paidOrderService.markRefundDue).toHaveBeenCalledTimes(2)
    expect(paidOrderService.markRefundDue).toHaveBeenNthCalledWith(
      2,
      'cart-1',
      { id: 'pay-1', amount, status: 'paid' }
    )
  })

  it('says paid but not ordered when the commerce integration refuses the order (422), and refunds it', async () => {
    const { service, paidOrderService, paymentService } = createService()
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
    expect(paymentService.cancelOrRefundPayment).toHaveBeenCalledTimes(1)
    expect(paymentService.cancelOrRefundPayment).toHaveBeenCalledWith({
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

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'cartChanged' },
    })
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

  it('has the storefront expire the product pages of the order an outage (503) answered for, once read', async () => {
    const { service, paidOrderService, revalidator } = createService()
    paidOrderService.createOrder.mockRejectedValue(
      new ServiceUnavailableException()
    )
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(revalidator.productsOrdered).toHaveBeenCalledWith(order)
  })

  it('has the storefront expire the product pages of the order an outage (503) answered for, read only after the next try (409)', async () => {
    const { service, paidOrderService, revalidator } = createService()
    paidOrderService.createOrder
      .mockRejectedValueOnce(new ServiceUnavailableException())
      .mockRejectedValueOnce(new ConflictException())
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order, paymentId: 'pay-1' })

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(2)
    expect(revalidator.productsOrdered).toHaveBeenCalledWith(order)
  })

  it("expires nothing when the order read after an outage is another payment's", async () => {
    const { service, paidOrderService, revalidator } = createService()
    paidOrderService.createOrder.mockRejectedValue(
      new ServiceUnavailableException()
    )
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ order, paymentId: 'pay-0' })

    expect(await service.settle('pay-1')).toEqual({
      status: 'unordered',
      refusal: { reason: 'alreadyOrdered' },
    })
    expect(revalidator.productsOrdered).not.toHaveBeenCalled()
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
      expect(paymentService.cancelOrRefundPayment).not.toHaveBeenCalled()
    }
  )

  it('lets any other error through', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(new Error('down'))

    await expect(service.settle('pay-1')).rejects.toThrow('down')
  })
})

describe('PaymentService.getPaymentMethods', () => {
  const billed = (country?: string) =>
    ({
      id: 'cart-1',
      grandTotal: amount,
      lineItems: [],
      billingAddress: country ? { country } : undefined,
    }) as unknown as CartResponse

  it.each([
    ['its billing country', 'DE'],
    ['no country before it has a billing address', undefined],
  ])(
    'asks the payment integration for the cart’s total and %s',
    async (_, country) => {
      const { service, paymentService, cartService } = createService()
      cartService.getCart.mockResolvedValue(billed(country))

      const { paymentMethods } = await service.getPaymentMethods()

      expect(paymentService.getPaymentMethods).toHaveBeenCalledWith({
        country,
        amount,
      })
      expect(paymentMethods.map(({ id }) => id)).toEqual(['invoice'])
    }
  )

  it('offers nothing without a cart, and does not ask', async () => {
    const { service, paymentService, cartService } = createService()
    cartService.getCart.mockResolvedValue(null)

    await expect(service.getPaymentMethods()).resolves.toEqual({
      paymentMethods: [],
    })
    expect(paymentService.getPaymentMethods).not.toHaveBeenCalled()
  })

  it('answers none, without failing, for an answer with no list', async () => {
    const { service, paymentService } = createService()
    paymentService.getPaymentMethods.mockResolvedValue(
      {} as { paymentMethods: object[] }
    )

    await expect(service.getPaymentMethods()).resolves.toEqual({
      paymentMethods: [],
    })
  })

  it('leaves out a method the shop does not support', async () => {
    const { service, paymentService } = createService()
    paymentService.getPaymentMethods.mockResolvedValue({
      paymentMethods: [
        {
          id: 'coins',
          name: 'Coins',
          method: 'crypto',
          provider: DEMO_PAYMENT_PROVIDER,
        },
        {
          id: 'card',
          name: 'Card',
          method: 'card',
          provider: DEMO_PAYMENT_PROVIDER,
        },
      ],
    })

    const { paymentMethods } = await service.getPaymentMethods()

    expect(paymentMethods.map(({ id }) => id)).toEqual(['card'])
  })
})

describe('PaymentService, the reason of a refused order', () => {
  const outOfStock = {
    reason: 'outOfStock',
    details: { lines: [{ lineItemId: 'line-1', availableQuantity: 1 }] },
  }

  it.each([
    ['short stock, its lines named', outOfStock],
    ['a missing price', { reason: 'missingPrice' }],
    ['a missing tax rate', { reason: 'missingTaxRate' }],
  ])('answers %s from the refusal, without its message', async (_, refusal) => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(
      new UnprocessableEntityException({ message: 'internal', ...refusal })
    )

    expect((await service.settle('pay-1')).refusal).toEqual(refusal)
  })

  it.each([
    [
      'its total is not the amount paid',
      (create: jest.Mock) => create.mockResolvedValue(null),
    ],
    [
      'it keeps being written to (409)',
      (create: jest.Mock) => create.mockRejectedValue(new ConflictException()),
    ],
  ])('answers cartChanged when %s', async (_, refuse) => {
    const { service, paidOrderService } = createService()
    refuse(paidOrderService.createOrder)

    expect((await service.settle('pay-1')).refusal).toEqual({
      reason: 'cartChanged',
    })
  })

  it.each([
    ['a missing price', { reason: 'missingPrice' }, 'missingPrice'],
    ['a missing tax rate', { reason: 'missingTaxRate' }, 'missingTaxRate'],
    ['nothing for short stock (found again later)', outOfStock, undefined],
  ])(
    'keeps %s with the refund mark, also when marked again after a conflict (409)',
    async (_, refusal, refused) => {
      const { service, paidOrderService } = createService()
      paidOrderService.createOrder.mockRejectedValue(
        new UnprocessableEntityException(refusal)
      )
      paidOrderService.markRefundDue.mockRejectedValueOnce(
        new ConflictException()
      )

      await service.settle('pay-1')

      const marked = { id: 'pay-1', amount, status: 'paid', refused }
      expect(paidOrderService.markRefundDue.mock.calls).toEqual([
        ['cart-1', marked],
        ['cart-1', marked],
      ])
    }
  )

  it('answers no reason for a refusal that names none', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(
      new UnprocessableEntityException('Some rule')
    )

    expect((await service.settle('pay-1')).refusal).toBeUndefined()
  })

  it('answers alreadyOrdered once another payment has the order, whatever refused this one', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)
    paidOrderService.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ order, paymentId: 'pay-2' })

    expect((await service.settle('pay-1')).refusal).toEqual({
      reason: 'alreadyOrdered',
    })
  })

  /** The shopper back with their own cookies, for a payment refused before with a reason only that settling saw. */
  async function backAfterRefusal() {
    const made = createService()
    await made.service.initiatePayment()
    const cookies = Reflect.get(made.service, 'cookieService')
    const signed = cookies.setCookie.mock.calls[0][1]
    Object.assign(cookies, { getCookie: () => signed })
    Object.assign(made.orderService, { getOwnCartId: async () => 'cart-1' })
    made.paidOrderService.createOrder.mockRejectedValue(
      new UnprocessableEntityException('No payment of this id')
    )
    return made
  }

  it('still answers unordered, with no reason, when that cart cannot be read', async () => {
    const { service, cartService } = await backAfterRefusal()
    cartService.getCart.mockRejectedValue(new ServiceUnavailableException())
    const degraded = jest.fn()
    setDegradedMarker(degraded)

    expect(await service.returnPayment('pay-9')).toEqual({
      status: 'unordered',
    })
    expect(degraded).toHaveBeenCalledTimes(1)
  })
})

describe('PaymentService.setPaymentMethod', () => {
  const request = {
    paymentMethodId: 'invoice',
    provider: DEMO_PAYMENT_PROVIDER,
    paymentMethodName: 'Invoice',
  }

  it('sets a payment method the provider offers for the cart', async () => {
    const { service, cartPaymentService, paymentService } = createService()

    await service.setPaymentMethod(request)

    expect(paymentService.getPaymentMethods).toHaveBeenCalledWith({
      country: undefined,
      amount,
    })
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

  it('refuses a method the shop leaves out as unsupported', async () => {
    const { service, cartPaymentService, paymentService } = createService()
    paymentService.getPaymentMethods.mockResolvedValue({
      paymentMethods: [
        { id: 'invoice', provider: DEMO_PAYMENT_PROVIDER, method: 'crypto' },
      ],
    })

    await expect(service.setPaymentMethod(request)).rejects.toBeInstanceOf(
      BadRequestException
    )
    expect(cartPaymentService.setPaymentMethod).not.toHaveBeenCalled()
  })

  it('refuses without a cart', async () => {
    const { service, cartPaymentService, cartService } = createService()
    cartService.getCart.mockResolvedValue(null)

    await expect(service.setPaymentMethod(request)).rejects.toBeInstanceOf(
      BadRequestException
    )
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
      withInventory: true,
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
          lineItems: [],
          paymentInfo: chosen,
          ...shipped,
        }) as unknown as CartResponse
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

  describe('a cart not ready to pay for', () => {
    const startWith = async (cart: object) => {
      const made = createService()
      made.cartService.getCart.mockResolvedValue({
        id: 'cart-1',
        grandTotal: amount,
        lineItems: [],
        ...cart,
      } as unknown as CartResponse)
      const answer = await made.service.initiatePayment().catch((e) => e)
      return { ...made, answer }
    }

    it.each([
      [
        'no shipping address',
        { shippingInfo: shipped.shippingInfo, paymentInfo: chosen },
        ['shippingAddress'],
      ],
      [
        'no delivery method',
        { shippingAddress: shipped.shippingAddress, paymentInfo: chosen },
        ['shippingMethod'],
      ],
      ['no payment method', shipped, ['paymentMethod']],
      [
        'none of them',
        {},
        ['shippingAddress', 'shippingMethod', 'paymentMethod'],
      ],
      ['no payment method, split over addresses', split, ['paymentMethod']],
    ])(
      'with %s is refused naming what is missing, and nothing is started',
      async (_, cart, missing) => {
        const { answer, paymentService, cartPaymentService } =
          await startWith(cart)

        expect(answer).toBeInstanceOf(FrontendSafeException)
        expect(answer.reason).toBe('checkoutIncomplete')
        expect(answer.details).toEqual({ missing })
        expect(paymentService.createPayment).not.toHaveBeenCalled()
        expect(cartPaymentService.startPayment).not.toHaveBeenCalled()
      }
    )

    it('starts when split, as each address has its own delivery method', async () => {
      const { answer } = await startWith({ ...split, paymentInfo: chosen })

      expect(answer).toHaveProperty('paymentLink')
    })
  })

  describe('lines above their stock', () => {
    /** A line of its own product unless `productId` names another line's */
    const line = (
      id: string,
      quantity: number,
      maxQuantity?: number,
      productId = `p-${id}`
    ) => ({
      id,
      productId,
      variantId: '1',
      quantity,
      ...(maxQuantity !== undefined && { maxQuantity }),
    })
    const cartWith = (...lineItems: ReturnType<typeof line>[]) =>
      ({
        id: 'cart-1',
        grandTotal: amount,
        lineItems,
        paymentInfo: chosen,
        ...shipped,
      }) as CartResponse

    it('refuses to start, naming every line above its stock, read with inventory after the attempts check, and starts nothing', async () => {
      const { service, paymentService, cartPaymentService, cartService } =
        createService()
      cartService.getCart.mockImplementation(async (options) =>
        options?.recalculate
          ? cartWith(
              line('line-1', 2, 1),
              line('line-2', 3, 3),
              line('line-3', 50),
              line('line-4', 1, 0)
            )
          : cartWith()
      )

      const error = await service.initiatePayment().catch((caught) => caught)

      expect(error).toBeInstanceOf(FrontendSafeException)
      expect(error.reason).toBe('quantityAboveStock')
      expect(error.details).toEqual({ lineItemIds: ['line-1', 'line-4'] })
      expect(cartService.getCart).toHaveBeenLastCalledWith({
        withInventory: true,
        recalculate: true,
      })
      expect(
        cartPaymentService.getPaymentAttempts.mock.invocationCallOrder[0]
      ).toBeLessThan(cartService.getCart.mock.invocationCallOrder[1]!)
      expect(paymentService.createPayment).not.toHaveBeenCalled()
      expect(cartPaymentService.startPayment).not.toHaveBeenCalled()
    })

    it('refuses lines of one variant that only together ask for more than its stock, naming each', async () => {
      const { service, paymentService, cartService } = createService()
      cartService.getCart.mockResolvedValue(
        cartWith(
          line('line-1', 2, 3, 'p-1'),
          line('line-2', 2, 3, 'p-1'),
          line('line-3', 1, 3)
        )
      )

      const error = await service.initiatePayment().catch((caught) => caught)

      expect(error.reason).toBe('quantityAboveStock')
      expect(error.details).toEqual({ lineItemIds: ['line-1', 'line-2'] })
      expect(paymentService.createPayment).not.toHaveBeenCalled()
    })

    it('starts for lines within their stock and lines that track none', async () => {
      const { service, paymentService, cartService } = createService()
      cartService.getCart.mockResolvedValue(
        cartWith(line('line-1', 2, 2), line('line-2', 99))
      )

      await service.initiatePayment()

      expect(paymentService.createPayment).toHaveBeenCalled()
    })

    it('refuses a code that stopped applying first, as the shopper removes it in the order summary', async () => {
      const { service, cartService } = createService()
      cartService.getCart.mockResolvedValue({
        ...cartWith(line('line-1', 2, 1)),
        discountCodes: [
          { id: 'dc-1', code: 'OLD', applied: false, reason: 'outOfPeriod' },
        ],
      })

      await expect(service.initiatePayment()).rejects.toMatchObject({
        reason: 'outOfPeriod',
      })
    })
  })

  describe('the cart’s payment method', () => {
    const billedTo = (country: string, paymentInfo: object | undefined) =>
      ({
        id: 'cart-1',
        grandTotal: amount,
        lineItems: [],
        billingAddress: { country },
        ...shipped,
        paymentInfo,
      }) as unknown as CartResponse

    it('refuses one no longer offered for the recalculated cart, asked with its billing country and total, and starts nothing', async () => {
      const { service, paymentService, cartPaymentService, cartService } =
        createService()
      cartService.getCart.mockImplementation(async (options) =>
        billedTo(options?.recalculate ? 'FR' : 'DE', chosen)
      )
      paymentService.getPaymentMethods.mockImplementation(async (query) => ({
        paymentMethods:
          query.country === 'FR'
            ? [
                {
                  id: 'prepayment',
                  name: 'Prepayment',
                  method: 'bank-transfer',
                  provider: DEMO_PAYMENT_PROVIDER,
                },
              ]
            : [{ ...chosen, id: 'invoice', name: 'Invoice' }],
      }))

      const error = await service.initiatePayment().catch((caught) => caught)

      expect(error).toBeInstanceOf(FrontendSafeException)
      expect(error.reason).toBe('paymentMethodNotOffered')
      expect(paymentService.getPaymentMethods).toHaveBeenLastCalledWith({
        country: 'FR',
        amount,
      })
      expect(paymentService.createPayment).not.toHaveBeenCalled()
      expect(cartPaymentService.startPayment).not.toHaveBeenCalled()
    })

    it.each([
      ['no method', undefined, 'checkoutIncomplete'],
      [
        'the method of another provider',
        { ...chosen, provider: 'other' },
        'paymentMethodNotOffered',
      ],
    ])('refuses a cart with %s, and starts nothing', async (_, info, why) => {
      const { service, paymentService, cartService } = createService()
      cartService.getCart.mockResolvedValue(billedTo('DE', info))

      await expect(service.initiatePayment()).rejects.toMatchObject({
        reason: why,
      })
      expect(paymentService.createPayment).not.toHaveBeenCalled()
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
    expect(paymentService.cancelOrRefundPayment).toHaveBeenCalledWith(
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
