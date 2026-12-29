import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { PaidOrderService, type CartService } from '../services'
import { CartPaymentService } from '../services/cart-payment.service'
import { createCartService, enUsMockApi } from './create-cart-service'

const logger = { setContext: mock.fn(), info: mock.fn() }

async function cartWithItem(service: CartService) {
  const { id } = await service.createCart()
  await service.addToCart(id, 'p-1', undefined, 2)
  return id
}

/** The cart ordered as paid in full, as the BFF places it. */
async function placeOrder(service: CartService, cartId: string) {
  const payment = new CartPaymentService(service)
  await payment.setPaymentMethod(cartId, {
    paymentMethodId: 'invoice',
    provider: 'mock',
    paymentMethodName: 'Invoice',
  })
  const amount = (await service.getCart(cartId)).grandTotal
  await payment.startPayment(cartId, {
    id: `pay-${cartId}`,
    amount,
    after: undefined,
  })
  const order = await new PaidOrderService(
    logger as never,
    enUsMockApi
  ).createOrder(cartId, { id: `pay-${cartId}`, amount, status: 'paid' })
  assert.ok(order, 'no order for the paid cart')
  return order
}

describe('mock CartService discount codes', () => {
  for (const [code, reason] of [
    ['NOPE', 'invalid'],
    ['constructor', 'invalid'],
    ['INACTIVE', 'inactive'],
    ['EXPIRED', 'outOfPeriod'],
    ['NOTYET', 'outOfPeriod'],
    ['USEDUP', 'usedUp'],
    ['OVER100', 'notApplicable'],
  ]) {
    it(`refuses ${code} with the ${reason} reason and leaves the cart as is`, async () => {
      const service = createCartService()
      const id = await cartWithItem(service)

      await assert.rejects(service.addDiscountCode(id, code), {
        name: 'DiscountCodeError',
        reason,
      })
      const cart = await service.getCart(id)
      assert.equal(cart.discountCodes, undefined)
      assert.equal(cart.grandTotal.regularPriceInCents, 2000)
    })
  }

  it('refuses a code already on the cart', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.addDiscountCode(id, 'SAVE10')

    await assert.rejects(service.addDiscountCode(id, 'SAVE10'), {
      name: 'DiscountCodeError',
      reason: 'alreadyApplied',
    })
  })

  it('takes SHIP2 off shipping: the shipping price stays, the reduced one and the discount carry it', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })

    const cart = await service.addDiscountCode(id, 'SHIP2')

    assert.equal(cart.shippingInfo?.price.regularPriceInCents, 300)
    assert.equal(cart.shippingInfo?.price.discountedPriceInCents, 100)
    assert.equal(cart.discountAmount?.regularPriceInCents, 200)
    assert.equal(cart.discountOnTotal, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000 + 100)
  })

  it('applies SHIP2 before a delivery method is chosen, and reduces shipping once one is', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)

    const unshipped = await service.addDiscountCode(id, 'SHIP2')
    assert.equal(unshipped.discountCodes?.[0]?.applied, true)
    assert.equal(unshipped.discountAmount, undefined)

    const shipped = await service.setShippingMethod(id, {
      shippingMethodId: 'express',
    })
    assert.equal(shipped.shippingInfo?.price.discountedPriceInCents, 100)
    assert.equal(shipped.grandTotal.regularPriceInCents, 2100)

    const removed = await service.removeDiscountCode(id, 'mock-discount-SHIP2')
    assert.equal(removed.shippingInfo?.price.discountedPriceInCents, undefined)
    assert.equal(removed.grandTotal.regularPriceInCents, 2300)
  })

  it('drops the reduced shipping of SHIP2 once a free delivery method replaces the paid one', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })
    await service.addDiscountCode(id, 'SHIP2')

    const cart = await service.setShippingMethod(id, {
      shippingMethodId: 'standard',
    })

    assert.equal(cart.shippingInfo?.price.regularPriceInCents, 0)
    assert.equal(cart.shippingInfo?.price.discountedPriceInCents, undefined)
    assert.equal(cart.discountAmount, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000)
  })

  it('drops the shipping discount of SHIP2 once the delivery method is cleared', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })
    await service.addDiscountCode(id, 'SHIP2')

    const cart = await service.setShippingMethod(id, { shippingMethodId: '' })

    assert.equal(cart.shippingInfo, undefined)
    assert.equal(cart.discountCodes?.[0]?.applied, true)
    assert.equal(cart.discountAmount, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000)
  })

  it('takes ORDER5 off the cart total, apart from the item discount of SAVE10', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })
    await service.addDiscountCode(id, 'SAVE10')

    const cart = await service.addDiscountCode(id, 'ORDER5')

    assert.equal(cart.discountOnTotal?.regularPriceInCents, 500)
    assert.equal(cart.discountAmount?.regularPriceInCents, 1000 + 500)
    assert.equal(cart.shippingInfo?.price.discountedPriceInCents, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 2000 + 300 - 1500)
  })

  it('caps ORDER5 at the subtotal and shipping, so the total does not drop below zero', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    await service.setShippingMethod(id, { shippingMethodId: 'express' })

    const cart = await service.addDiscountCode(id, 'ORDER5')

    assert.equal(cart.discountOnTotal?.regularPriceInCents, 300)
    assert.equal(cart.discountAmount?.regularPriceInCents, 300)
    assert.equal(cart.grandTotal.regularPriceInCents, 0)
  })

  it('caps ORDER5 at the shipping of a split too, once the items are fully discounted', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    const added = await service.addToCart(id, 'p-1')
    await service.setShippingSplit(id, [
      {
        key: 'home',
        address: {
          firstName: 'Ada',
          lastName: 'Lovelace',
          streetName: 'Main Street 1',
          postalCode: '10115',
          city: 'Berlin',
          country: 'DE',
          email: 'ada@example.com',
        },
        lines: [{ lineItemId: added.lineItems[0]?.id ?? '', quantity: 1 }],
      },
    ])
    await service.setSplitShippingMethod(id, 'home', 'express')
    await service.addDiscountCode(id, 'SAVE10')

    const cart = await service.addDiscountCode(id, 'ORDER5')

    assert.equal(cart.discountOnTotal?.regularPriceInCents, 300)
    assert.equal(cart.discountAmount?.regularPriceInCents, 1000 + 300)
    assert.equal(cart.grandTotal.regularPriceInCents, 0)
  })

  it('carries the order discount and the reduced shipping into the order placed from the cart', async () => {
    const service = createCartService()
    const id = await cartWithItem(service)
    await service.setShippingMethod(id, { shippingMethodId: 'express' })
    await service.addDiscountCode(id, 'SHIP2')
    await service.addDiscountCode(id, 'ORDER5')

    const order = await placeOrder(service, id)

    assert.equal(order.discountOnTotal?.regularPriceInCents, 500)
    assert.equal(order.discountAmount?.regularPriceInCents, 200 + 500)
    assert.equal(order.shippingInfo?.price.regularPriceInCents, 300)
    assert.equal(order.shippingInfo?.price.discountedPriceInCents, 100)
    assert.equal(order.grandTotal.regularPriceInCents, 2000 + 300 - 700)
  })

  it('keeps OVER100 on the cart with its reason once the items drop below 100.00', async () => {
    const service = createCartService()
    const { id } = await service.createCart()
    const { lineItems } = await service.addToCart(id, 'p-1', undefined, 10)
    const applied = await service.addDiscountCode(id, 'OVER100')
    assert.equal(applied.grandTotal.regularPriceInCents, 9000)

    const cart = await service.updateCartItem(id, lineItems[0].id, 9)

    assert.deepEqual(cart.discountCodes, [
      {
        id: 'mock-discount-OVER100',
        code: 'OVER100',
        applied: false,
        reason: 'notApplicable',
      },
    ])
    assert.equal(cart.discountAmount, undefined)
    assert.equal(cart.grandTotal.regularPriceInCents, 9000)
  })
})
