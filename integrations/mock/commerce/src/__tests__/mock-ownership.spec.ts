import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { CartService, CustomerService, OrderService } from '..'
import { CartPaymentService } from '../services'
import { DEMO_PAYMENT_PROVIDER } from '@core/contracts/cart/payment-method'
import {
  MockSessionService,
  endSession,
  getSessionId,
  hashPassword,
  openSession,
  saveCustomer,
  signedIn,
} from '@integrations/mock-core'

const PASSWORD = 'Secret123!'

function createServices() {
  let accessToken: string | undefined
  const sessions = new MockSessionService({
    getAccessToken: async () => accessToken,
  } as never)
  const logger = { setContext: mock.fn(), warn: mock.fn(), info: mock.fn() }
  const language = { getCurrentLanguage: () => 'en-US' }

  return {
    useToken: (token?: string) => {
      accessToken = token
    },
    customer: new CustomerService(sessions),
    cart: new CartService(
      language as never,
      logger as never,
      sessions,
      {} as never
    ),
    order: new OrderService(logger as never, sessions),
  }
}

let counter = 0
const uniqueEmail = () => `mock-commerce-${Date.now()}-${counter++}@example.com`

/** A verified customer, as mock sign-up and email confirmation leave it. */
async function registerVerified(email: string) {
  const id = `mock-customer-${randomUUID()}`
  saveCustomer({
    id,
    email,
    firstName: 'Ada',
    lastName: 'Lovelace',
    version: 1,
    passwordHash: await hashPassword(PASSWORD),
    isEmailVerified: true,
    addresses: [],
  })
  return id
}

const guestSession = () => openSession().tokens

/** Orders need an authorized payment. */
async function payCart(
  services: ReturnType<typeof createServices>,
  cartId: string
) {
  const payment = new CartPaymentService(services.cart)
  await payment.setPaymentMethod(cartId, {
    paymentMethodId: 'invoice',
    provider: DEMO_PAYMENT_PROVIDER,
    paymentMethodName: 'Invoice',
  })
  await payment.recordPaymentAuthorization(cartId, DEMO_PAYMENT_PROVIDER)
}

/** Sign-in as mock auth does it: a fresh customer session, and the guest's session handed over and ended. */
function signIn(customerId: string, guestAccessToken?: string) {
  const { sessionId, tokens } = openSession(customerId)
  const guestSessionId = getSessionId(guestAccessToken)
  if (guestSessionId) {
    signedIn(guestSessionId, customerId)
    endSession(guestSessionId)
  }
  return { sessionId, ...tokens }
}

describe('mock customer, cart and order ownership', () => {
  it('moves the guest cart to the customer at sign-in', async () => {
    const services = createServices()
    const customerId = await registerVerified(uniqueEmail())

    const guest = guestSession()
    services.useToken(guest.accessToken)
    const guestCart = await services.cart.createCart()
    assert.equal(await services.cart.getActiveCart(), null)

    services.useToken(signIn(customerId, guest.accessToken).accessToken)

    assert.partialDeepStrictEqual(await services.cart.getActiveCart(), {
      id: guestCart.id,
    })
  })

  it('merges the guest cart into the customer cart at sign-in', async () => {
    const services = createServices()
    const customerId = await registerVerified(uniqueEmail())
    services.useToken(signIn(customerId).accessToken)
    const customerCart = await services.cart.createCart()
    const { version } = await services.cart.addToCart(
      customerCart.id,
      'p-1',
      'v-1'
    )

    const guest = guestSession()
    services.useToken(guest.accessToken)
    const guestCart = await services.cart.createCart()
    await services.cart.addToCart(guestCart.id, 'p-1', 'v-1')
    await services.cart.addToCart(guestCart.id, 'p-2', 'v-2')

    services.useToken(signIn(customerId, guest.accessToken).accessToken)

    const active = await services.cart.getActiveCart()
    assert.equal(active?.id, customerCart.id)
    assert.deepEqual(
      active?.lineItems.map(({ productId, quantity }) => [productId, quantity]),
      [
        ['p-1', 2],
        ['p-2', 1],
      ]
    )
    assert.equal(active?.itemCount, 3)
    // The merge is a write: a check made before it no longer holds
    assert.equal(active?.version, version! + 1)
    await assert.rejects(services.cart.getCart(guestCart.id), {
      status: 404,
    })
  })

  it('stores the billing email on the order and lists it for the customer', async () => {
    const services = createServices()
    const email = uniqueEmail()
    const customerId = await registerVerified(email)
    services.useToken(signIn(customerId).accessToken)

    const cart = await services.cart.createCart()
    await services.cart.addToCart(cart.id, 'p-1')
    await services.cart.setBillingAddress(cart.id, {
      firstName: 'Ada',
      lastName: 'Lovelace',
      streetName: 'Main Street',
      postalCode: '10001',
      city: 'New York',
      country: 'US',
      email,
    })
    await payCart(services, cart.id)
    const order = await services.order.createOrder({ cartId: cart.id })

    assert.equal(order.email, email)
    const history = await services.order.getOrders()
    assert.deepEqual(
      history.orders.map(({ id }) => id),
      [order.id]
    )

    services.useToken(undefined)
    assert.partialDeepStrictEqual(await services.order.getOrders(), {
      total: 0,
    })
  })

  it('answers not found for an order another owner placed', async () => {
    const services = createServices()
    services.useToken(guestSession().accessToken)
    const cart = await services.cart.createCart()
    await services.cart.addToCart(cart.id, 'p-1')
    await payCart(services, cart.id)
    const order = await services.order.createOrder({ cartId: cart.id })
    assert.equal((await services.order.getOrder(order.id)).id, order.id)

    services.useToken(guestSession().accessToken)
    await assert.rejects(services.order.getOrder(order.id), NotFoundException)
    services.useToken(undefined)
    await assert.rejects(services.order.getOrder(order.id), NotFoundException)
  })

  it('checks the password and uniqueness when changing the email', async () => {
    const services = createServices()
    const email = uniqueEmail()
    const otherEmail = uniqueEmail()
    const customerId = await registerVerified(email)
    await registerVerified(otherEmail)
    services.useToken(signIn(customerId).accessToken)

    await assert.rejects(
      services.customer.changeCustomerEmail({
        email: uniqueEmail(),
        currentPassword: 'wrong',
      }),
      { status: 400 }
    )
    await assert.rejects(
      services.customer.changeCustomerEmail({
        email,
        currentPassword: PASSWORD,
      }),
      { status: 400 }
    )
    await assert.rejects(
      services.customer.changeCustomerEmail({
        email: otherEmail,
        currentPassword: PASSWORD,
      }),
      { status: 409 }
    )

    const newEmail = uniqueEmail()
    assert.partialDeepStrictEqual(
      await services.customer.changeCustomerEmail({
        email: newEmail,
        currentPassword: PASSWORD,
      }),
      { email: newEmail, isEmailVerified: false }
    )
  })

  it('rejects customer calls from a guest session', async () => {
    const services = createServices()
    services.useToken(guestSession().accessToken)

    await assert.rejects(services.customer.getCurrentCustomer(), {
      status: 401,
    })
  })

  it('keeps the order history after the session that placed it ends', async () => {
    const services = createServices()
    const customerId = await registerVerified(uniqueEmail())
    const first = signIn(customerId)
    services.useToken(first.accessToken)
    const cart = await services.cart.createCart()
    await payCart(services, cart.id)
    const order = await services.order.createOrder({ cartId: cart.id })
    endSession(first.sessionId)

    services.useToken(signIn(customerId).accessToken)

    const history = await services.order.getOrders()
    assert.deepEqual(
      history.orders.map(({ id }) => id),
      [order.id]
    )
  })
})
