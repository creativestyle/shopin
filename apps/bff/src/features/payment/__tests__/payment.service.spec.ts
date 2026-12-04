import {
  BadRequestException,
  ConflictException,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { DEMO_PAYMENT_PROVIDER } from '@core/contracts/cart/payment-method'
import { PaymentService } from '../payment.service'

const amount = { regularPriceInCents: 1000, currency: 'EUR', fractionDigits: 2 }
const order = { id: 'order-1' }

beforeAll(() => Logger.overrideLogger(false))

function createService() {
  const paymentService = {
    getPaymentResult: jest.fn(async () => ({
      cartId: 'cart-1',
      amount,
      status: 'paid',
    })),
    createPayment: jest.fn(),
    getPaymentMethods: jest.fn(async () => ({
      paymentMethods: [{ id: 'invoice', provider: DEMO_PAYMENT_PROVIDER }],
    })),
  }
  const paidOrderService = {
    findOrder: jest.fn(async () => null as typeof order | null),
    createOrder: jest.fn(async () => order as typeof order | null),
  }
  const cartPaymentService = {
    verifyAndUpdatePaymentAmounts: jest.fn(),
    setPaymentMethod: jest.fn(),
  }
  const orderService = { forgetOwnCart: jest.fn() }
  const service = new PaymentService(
    {
      getServices: () => ({
        paymentService,
        paidOrderService,
        cartPaymentService,
      }),
    } as never,
    {
      getCart: async () => ({ id: 'cart-1', grandTotal: amount }),
      getOrCreateCartId: async () => 'cart-1',
    } as never,
    orderService as never,
    { setCookie: jest.fn(), createCookieOptions: jest.fn() } as never,
    { getOrThrow: () => 'key' } as never
  )
  return {
    service,
    paymentService,
    paidOrderService,
    orderService,
    cartPaymentService,
  }
}

describe('PaymentService.settle', () => {
  afterEach(() => jest.restoreAllMocks())

  it('orders the cart for the amount the payment integration says was paid', async () => {
    const { service, paidOrderService } = createService()

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledWith('cart-1', amount)
  })

  it('creates nothing when the cart total is not the amount paid, and says paid but not ordered', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
  })

  it('says paid but not ordered when the commerce integration refuses the order (422), and logs it for a refund', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockRejectedValue(
      new UnprocessableEntityException()
    )

    expect(await service.settle('pay-1')).toEqual({ status: 'unordered' })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(1)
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
      .mockResolvedValueOnce(order)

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
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(2)
  })

  it('lets an outage (503) through, unlogged, for the next return or notification', async () => {
    const { service, paidOrderService } = createService()
    const logged = jest.spyOn(Logger.prototype, 'error')
    paidOrderService.createOrder.mockRejectedValue(
      new ServiceUnavailableException()
    )

    await expect(service.settle('pay-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException
    )
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(1)
    expect(logged).not.toHaveBeenCalled()
  })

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
