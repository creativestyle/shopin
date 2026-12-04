import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  BadRequestException,
  ConflictException,
  HttpStatus,
} from '@nestjs/common'
import { DEMO_PAYMENT_PROVIDER } from '@core/contracts/cart/payment-method'
import { CartPaymentService, CartService, OrderService } from '../services'

function createServices() {
  const cartService = new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { setContext: mock.fn(), warn: mock.fn() } as never,
    { getOwner: async () => undefined } as never
  )
  const cartPaymentService = new CartPaymentService(cartService)
  const orderService = new OrderService(
    { setContext: mock.fn(), info: mock.fn() } as never,
    {} as never
  )
  return { cartService, cartPaymentService, orderService }
}

async function cartWithPayment(
  services: ReturnType<typeof createServices>,
  provider = DEMO_PAYMENT_PROVIDER
) {
  const { id } = await services.cartService.createCart()
  await services.cartService.addToCart(id, 'p-1', undefined, 1)
  await services.cartPaymentService.setPaymentMethod(id, {
    paymentMethodId: 'invoice',
    provider,
    paymentMethodName: 'Invoice',
  })
  await services.cartPaymentService.verifyAndUpdatePaymentAmounts(id)
  return id
}

describe('mock orders from paid carts', () => {
  it('refuses to order a cart whose payment is not authorized', async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services)

    await assert.rejects(services.orderService.createOrder({ cartId }), {
      status: HttpStatus.PAYMENT_REQUIRED,
    })
  })

  it('orders the cart once the demo payment is authorized', async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services)

    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_PROVIDER
    )
    // A repeated Pay Now keeps the one authorization
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_PROVIDER
    )

    const order = await services.orderService.createOrder({ cartId })
    assert.match(order.id, /^mock-order-/)
  })

  it('refuses the order when the cart grew after the authorization', async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_PROVIDER
    )

    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)

    await assert.rejects(services.orderService.createOrder({ cartId }), {
      status: HttpStatus.PAYMENT_REQUIRED,
    })
  })

  it('authorizes the grown cart again and then orders it', async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_PROVIDER
    )
    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)

    await services.cartPaymentService.verifyAndUpdatePaymentAmounts(cartId)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_PROVIDER
    )

    const cart = await services.cartService.getCart(cartId)
    assert.deepEqual(cart.paymentInfo?.amount, cart.grandTotal)
    const order = await services.orderService.createOrder({ cartId })
    assert.match(order.id, /^mock-order-/)
  })

  it('authorizes the current total when the cart changed after the redirect', async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services)
    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)

    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_PROVIDER
    )

    const order = await services.orderService.createOrder({ cartId })
    assert.match(order.id, /^mock-order-/)
  })

  it('replaces a demo authorization when the shopper picks another method', async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services)
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_PROVIDER
    )

    const cart = await services.cartPaymentService.setPaymentMethod(cartId, {
      paymentMethodId: 'prepayment',
      provider: DEMO_PAYMENT_PROVIDER,
      paymentMethodName: 'Prepayment',
    })

    assert.equal(cart.paymentInfo?.method, 'prepayment')
    // The new payment is not authorized yet
    await assert.rejects(services.orderService.createOrder({ cartId }), {
      status: HttpStatus.PAYMENT_REQUIRED,
    })
  })

  it("keeps another provider's authorization", async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services, 'mollie')
    await services.cartPaymentService.recordPaymentAuthorization(
      cartId,
      'mollie'
    )

    await assert.rejects(
      services.cartPaymentService.setPaymentMethod(cartId, {
        paymentMethodId: 'prepayment',
        provider: DEMO_PAYMENT_PROVIDER,
        paymentMethodName: 'Prepayment',
      }),
      ConflictException
    )

    await services.cartService.addToCart(cartId, 'p-1', undefined, 1)
    await assert.rejects(
      services.cartPaymentService.verifyAndUpdatePaymentAmounts(cartId),
      { message: /cannot be updated/ }
    )
  })

  it('authorizes only a payment made through the given provider', async () => {
    const services = createServices()
    const cartId = await cartWithPayment(services)

    await assert.rejects(
      services.cartPaymentService.recordPaymentAuthorization(cartId, 'mollie'),
      BadRequestException
    )
  })
})
