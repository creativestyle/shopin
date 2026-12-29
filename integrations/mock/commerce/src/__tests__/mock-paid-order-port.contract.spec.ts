import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { NotFoundException } from '@nestjs/common'
import { describePaidOrderPortContract } from '@core/contracts/testing/paid-order-port.contract'
import { MockSessionService } from '@integrations/mock-core'
import { CartService, PaidOrderService } from '..'
import { CartPaymentService } from '../services/cart-payment.service'
import { enUsMockApi } from './create-cart-service'
import { cartStore } from '../services/cart.service'
import { paymentAttemptStore } from '../services/order.service'
import { MockOrderHooksController } from '../test-hooks'

const logger = { setContext: mock.fn(), warn: mock.fn(), info: mock.fn() }
const carts = new CartService(
  { getCurrentLanguage: () => 'en-US' } as never,
  logger as never,
  new MockSessionService({ getAccessToken: async () => undefined } as never),
  enUsMockApi
)

describePaidOrderPortContract('mock', {
  services: async () => ({
    cartPayment: new CartPaymentService(carts),
    paidOrder: new PaidOrderService(logger as never, enUsMockApi),
  }),
  newCart: async (cartPayment) => {
    const { id } = await carts.addToCart(
      (await carts.createCart()).id,
      'p-1',
      '1'
    )
    const cart = await cartPayment.setPaymentMethod(id, {
      paymentMethodId: 'invoice',
      provider: 'mock',
      paymentMethodName: 'Invoice',
    })
    return { cartId: id, total: cart.grandTotal }
  },
  addItem: async (cartId) =>
    (await carts.addToCart(cartId, 'p-2', '1')).grandTotal,
  removeCart: async (cartId) => void cartStore.delete(cartId),
  attemptState: async (paymentId) => paymentAttemptStore.get(paymentId)?.state,
  refundRecorded: async (paymentId) =>
    paymentAttemptStore.get(paymentId)?.refunded === true,
})

describe('the missing-price hook', () => {
  const hook = (value?: string) =>
    new MockOrderHooksController({ get: () => value } as never)

  it('is not found unless MOCK_COMMERCE_TEST_HOOKS is true, nor for an unknown cart', async () => {
    const { id } = await carts.createCart()
    assert.throws(() => hook().missingPrice(id), NotFoundException)
    assert.throws(() => hook('true').missingPrice('no-cart'), NotFoundException)
  })
})
