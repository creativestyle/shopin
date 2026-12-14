import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  CartResponseSchema,
  CartVersionConflictError,
} from '@core/contracts/cart/cart'
import { ShippingMethodsResponseSchema } from '@core/contracts/cart/shipping-method'
import { createCartService } from './create-cart-service'
import { CartPaymentService } from '../services/cart-payment.service'

function createServices() {
  const cartService = createCartService()
  return { cartService, paymentService: new CartPaymentService(cartService) }
}

describe('mock CartPaymentService', () => {
  it('sets the payment as a flat, neutral summary of the cart total', async () => {
    const { cartService, paymentService } = createServices()
    const { id } = await cartService.createCart()
    await cartService.addToCart(id, 'p-1', undefined, 2)

    const cart = await paymentService.setPaymentMethod(id, {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })

    const summary = {
      method: 'invoice',
      provider: 'mocked',
      name: 'Invoice',
      status: 'pending',
      amount: cart.grandTotal,
    }
    assert.deepEqual(CartResponseSchema.parse(cart).paymentInfo, summary)
    assert.deepEqual(cart.paymentInfo, summary)
  })

  it('starting a payment records it as an attempt, and the cart shows the amount it started at', async () => {
    const { cartService, paymentService } = createServices()
    const { id } = await cartService.createCart()
    await cartService.addToCart(id, 'p-1', undefined, 2)
    await paymentService.setPaymentMethod(id, {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })
    const discounted = await cartService.addDiscountCode(id, 'SAVE10')

    await paymentService.startPayment(id, {
      id: 'pay-1',
      amount: discounted.grandTotal,
      after: undefined,
    })

    const { paymentInfo, version } = await cartService.getCart(id)
    assert.deepEqual(paymentInfo?.amount, discounted.grandTotal)
    assert.equal(version, discounted.version! + 1)
    assert.equal(paymentInfo?.name, 'Invoice')
    assert.deepEqual(await paymentService.getPaymentAttempts(id), [
      { id: 'pay-1', state: 'started' },
    ])
  })

  it('setting the payment is a new cart version, as every other write', async () => {
    const { cartService, paymentService } = createServices()
    const { id } = await cartService.createCart()
    const { version } = await cartService.addToCart(id, 'p-1')

    const paid = await paymentService.setPaymentMethod(id, {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })

    assert.equal(paid.version, version! + 1)
    await assert.rejects(
      cartService.addDiscountCode(id, 'SAVE10', { expectedVersion: version }),
      CartVersionConflictError
    )
  })
})

describe('mock CartService shipping methods', () => {
  it('prices shipping with the shared price type', async () => {
    const { cartService } = createServices()

    const response = await cartService.getShippingMethods('cart-1')

    assert.deepEqual(ShippingMethodsResponseSchema.parse(response), response)
    assert.deepEqual(response.shippingMethods[1]?.price, {
      regularPriceInCents: 300,
      currency: 'USD',
      fractionDigits: 2,
    })
  })
})
