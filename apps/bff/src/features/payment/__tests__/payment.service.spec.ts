import { ConflictException, Logger } from '@nestjs/common'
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
  }
  const paidOrderService = {
    findOrder: jest.fn(async () => null as typeof order | null),
    createOrder: jest.fn(async () => order as typeof order | null),
  }
  const cartPaymentService = { verifyAndUpdatePaymentAmounts: jest.fn() }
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
    } as never,
    orderService as never,
    { setCookie: jest.fn(), createCookieOptions: jest.fn() } as never,
    { getOrThrow: () => 'key' } as never
  )
  return { service, paymentService, paidOrderService, orderService }
}

describe('PaymentService.settle', () => {
  it('orders the cart for the amount the payment integration says was paid', async () => {
    const { service, paidOrderService } = createService()

    expect(await service.settle('pay-1')).toEqual({ status: 'paid', order })
    expect(paidOrderService.createOrder).toHaveBeenCalledWith('cart-1', amount)
  })

  it('creates nothing when the cart total is not the amount paid', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockResolvedValue(null)

    expect(await service.settle('pay-1')).toEqual({ status: 'failed' })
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

  it('calls a cart that keeps changing between check and order failed', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(new ConflictException())

    expect(await service.settle('pay-1')).toEqual({ status: 'failed' })
    expect(paidOrderService.createOrder).toHaveBeenCalledTimes(2)
  })

  it('lets any other error through', async () => {
    const { service, paidOrderService } = createService()
    paidOrderService.createOrder.mockRejectedValue(new Error('down'))

    await expect(service.settle('pay-1')).rejects.toThrow('down')
  })
})

describe('PaymentService.initiatePayment', () => {
  it('starts no second payment for a cart the provider already got ordered, and forgets that cart', async () => {
    const { service, paymentService, paidOrderService, orderService } =
      createService()
    paidOrderService.findOrder.mockResolvedValue(order)

    await expect(service.initiatePayment()).rejects.toBeInstanceOf(
      ConflictException
    )
    expect(paymentService.createPayment).not.toHaveBeenCalled()
    expect(orderService.forgetOwnCart).toHaveBeenCalled()
  })
})
