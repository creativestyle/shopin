import {
  BadRequestException,
  ConflictException,
  HttpStatus,
} from '@nestjs/common'
import { DEMO_PAYMENT_INTERFACE } from '@core/contracts/cart/payment-method'
import { CartPaymentService, CartService, OrderService } from '../services'
import { cartStore } from '../services/cart.service'

function createServices() {
  const cartService = new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { setContext: jest.fn(), warn: jest.fn() } as never,
    { getOwner: async () => undefined } as never
  )
  const cartPaymentService = new CartPaymentService(cartService)
  const orderService = new OrderService(
    { setContext: jest.fn(), info: jest.fn() } as never,
    {} as never
  )
  return { cartService, cartPaymentService, orderService }
}

async function cartWithDemoPayment(
  services: ReturnType<typeof createServices>
) {
  const { id } = await services.cartService.createCart()
  await services.cartService.addToCart(id, 'p-1', undefined, 1)
  await services.cartPaymentService.setPaymentMethod(id, {
    paymentMethodId: 'invoice',
    paymentInterface: DEMO_PAYMENT_INTERFACE,
    paymentMethodName: 'Invoice',
  })
  await services.cartPaymentService.verifyAndUpdatePaymentAmounts(id)
  return id
}

describe('mock orders from paid carts', () => {
  it('refuses to order a cart whose payment is not authorized', async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)

    await expect(
      services.orderService.createOrder({ cartId })
    ).rejects.toMatchObject({ status: HttpStatus.PAYMENT_REQUIRED })
  })

  it('orders the cart once the demo payment is authorized', async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)

    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )
    // A repeated Pay Now keeps the one authorization
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )
    const cart = await services.cartService.getCart(cartId)
    expect(cart.paymentInfo?.payments?.[0]?.transactions).toHaveLength(1)

    const order = await services.orderService.createOrder({ cartId })
    expect(order.id).toMatch(/^mock-order-/)
  })

  it('refuses the order when the cart grew after the authorization', async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )

    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)

    await expect(
      services.orderService.createOrder({ cartId })
    ).rejects.toMatchObject({ status: HttpStatus.PAYMENT_REQUIRED })
  })

  it('authorizes the grown cart again and then orders it', async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )
    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)

    await services.cartPaymentService.verifyAndUpdatePaymentAmounts(cartId)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )

    const cart = await services.cartService.getCart(cartId)
    const [payment] = cart.paymentInfo?.payments ?? []
    expect(payment?.transactions?.[0]?.amount.centAmount).toBe(
      cart.grandTotal.regularPriceInCents
    )
    const order = await services.orderService.createOrder({ cartId })
    expect(order.id).toMatch(/^mock-order-/)
  })

  it('authorizes the current total when the cart changed after the redirect', async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)
    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)

    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )

    const order = await services.orderService.createOrder({ cartId })
    expect(order.id).toMatch(/^mock-order-/)
  })

  it('replaces a demo authorization when the shopper picks another method', async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )

    const cart = await services.cartPaymentService.setPaymentMethod(cartId, {
      paymentMethodId: 'prepayment',
      paymentInterface: DEMO_PAYMENT_INTERFACE,
      paymentMethodName: 'Prepayment',
    })

    const [payment] = cart.paymentInfo?.payments ?? []
    expect(payment?.paymentMethodInfo?.method).toBe('prepayment')
    expect(payment?.transactions ?? []).toHaveLength(0)
  })

  it("keeps another provider's authorization", async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)
    const cart = cartStore.get(cartId)!
    const [payment] = cart.paymentInfo!.payments!
    cartStore.set(cartId, {
      ...cart,
      paymentInfo: {
        payments: [
          {
            ...payment!,
            paymentMethodInfo: { method: 'card', paymentInterface: 'mollie' },
            transactions: [
              {
                id: 't',
                type: 'Authorization',
                state: 'Success',
                amount: payment!.amountPlanned!,
              },
            ],
          },
        ],
      },
    })

    await expect(
      services.cartPaymentService.setPaymentMethod(cartId, {
        paymentMethodId: 'invoice',
        paymentInterface: DEMO_PAYMENT_INTERFACE,
        paymentMethodName: 'Invoice',
      })
    ).rejects.toBeInstanceOf(ConflictException)

    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)
    await expect(
      services.cartPaymentService.verifyAndUpdatePaymentAmounts(cartId)
    ).rejects.toThrow('cannot be updated')
  })

  it('authorizes only a payment made through the given interface', async () => {
    const services = createServices()
    const cartId = await cartWithDemoPayment(services)

    await expect(
      services.cartPaymentService.recordPaymentAuthorization(cartId, 'mollie')
    ).rejects.toBeInstanceOf(BadRequestException)
  })
})
