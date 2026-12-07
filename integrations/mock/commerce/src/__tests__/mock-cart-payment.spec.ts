import {
  CartResponseSchema,
  CartVersionConflictError,
} from '@core/contracts/cart/cart'
import { ShippingMethodsResponseSchema } from '@core/contracts/cart/shipping-method'
import { CartService } from '..'
import { CartPaymentService } from '../services/cart-payment.service'

function createServices() {
  const cartService = new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { setContext: jest.fn(), warn: jest.fn() } as never,
    { getOwner: async () => undefined } as never
  )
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
    expect(CartResponseSchema.parse(cart).paymentInfo).toEqual(summary)
    expect(cart.paymentInfo).toEqual(summary)
  })

  it('brings the payment amount up to date with the cart total before the order', async () => {
    const { cartService, paymentService } = createServices()
    const { id } = await cartService.createCart()
    await cartService.addToCart(id, 'p-1', undefined, 2)
    await paymentService.setPaymentMethod(id, {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })
    const discounted = await cartService.addDiscountCode(id, 'SAVE10')

    await paymentService.verifyAndUpdatePaymentAmounts(id)

    const { paymentInfo, version } = await cartService.getCart(id)
    expect(paymentInfo?.amount).toEqual(discounted.grandTotal)
    expect(version).toBe(discounted.version! + 1)
    expect(paymentInfo?.name).toBe('Invoice')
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

    expect(paid.version).toBe(version! + 1)
    await expect(
      cartService.addDiscountCode(id, 'SAVE10', { expectedVersion: version })
    ).rejects.toBeInstanceOf(CartVersionConflictError)
  })
})

describe('mock CartService shipping methods', () => {
  it('prices shipping with the shared price type', async () => {
    const { cartService } = createServices()

    const response = await cartService.getShippingMethods('cart-1')

    expect(ShippingMethodsResponseSchema.parse(response)).toEqual(response)
    expect(response.shippingMethods[1]?.price).toEqual({
      regularPriceInCents: 300,
      currency: 'USD',
      fractionDigits: 2,
    })
  })
})
