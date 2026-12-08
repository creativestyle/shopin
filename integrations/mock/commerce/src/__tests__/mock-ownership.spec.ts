import { NotFoundException } from '@nestjs/common'
import { randomUUID } from 'crypto'
import {
  CartService,
  CustomerService,
  OrderService,
  PaidOrderService,
} from '..'
import { CartPaymentService } from '../services/cart-payment.service'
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
  const logger = { setContext: jest.fn(), warn: jest.fn(), info: jest.fn() }
  const language = { getCurrentLanguage: () => 'en-US' }

  const cart = new CartService(language as never, logger as never, sessions)
  const paidOrder = new PaidOrderService(logger as never)

  return {
    useToken: (token?: string) => {
      accessToken = token
    },
    customer: new CustomerService(sessions),
    cart,
    order: new OrderService(logger as never, sessions),
    paidOrder: {
      /** The cart ordered as paid in full */
      place: async (cartId: string) => {
        const payment = new CartPaymentService(cart)
        await payment.setPaymentMethod(cartId, {
          paymentMethodId: 'invoice',
          provider: 'mock',
          paymentMethodName: 'Invoice',
        })
        const amount = (await cart.getCart(cartId)).grandTotal
        await payment.startPayment(cartId, {
          id: `pay-${cartId}`,
          amount,
          after: undefined,
        })
        const order = await paidOrder.createOrder(cartId, {
          id: `pay-${cartId}`,
          amount,
          status: 'paid',
        })
        expect(order).not.toBeNull()
        return order!
      },
    },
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
    await expect(services.cart.getActiveCart()).resolves.toBeNull()

    services.useToken(signIn(customerId, guest.accessToken).accessToken)

    await expect(services.cart.getActiveCart()).resolves.toMatchObject({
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
    expect(active?.id).toBe(customerCart.id)
    expect(
      active?.lineItems.map(({ productId, quantity }) => [productId, quantity])
    ).toEqual([
      ['p-1', 2],
      ['p-2', 1],
    ])
    expect(active?.itemCount).toBe(3)
    // The merge is a write: a check made before it no longer holds
    expect(active?.version).toBe(version! + 1)
    await expect(services.cart.getCart(guestCart.id)).rejects.toMatchObject({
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
    const order = await services.paidOrder.place(cart.id)

    expect(order.email).toBe(email)
    const history = await services.order.getOrders()
    expect(history.orders.map(({ id }) => id)).toEqual([order.id])

    services.useToken(undefined)
    await expect(services.order.getOrders()).resolves.toMatchObject({
      total: 0,
    })
  })

  it('answers not found for an order another owner placed', async () => {
    const services = createServices()
    services.useToken(guestSession().accessToken)
    const cart = await services.cart.createCart()
    await services.cart.addToCart(cart.id, 'p-1')
    const order = await services.paidOrder.place(cart.id)
    await expect(services.order.getOrder(order.id)).resolves.toMatchObject({
      id: order.id,
    })

    services.useToken(guestSession().accessToken)
    await expect(services.order.getOrder(order.id)).rejects.toBeInstanceOf(
      NotFoundException
    )
    services.useToken(undefined)
    await expect(services.order.getOrder(order.id)).rejects.toBeInstanceOf(
      NotFoundException
    )
  })

  it('checks the password and uniqueness when changing the email', async () => {
    const services = createServices()
    const email = uniqueEmail()
    const otherEmail = uniqueEmail()
    const customerId = await registerVerified(email)
    await registerVerified(otherEmail)
    services.useToken(signIn(customerId).accessToken)

    await expect(
      services.customer.changeCustomerEmail({
        email: uniqueEmail(),
        currentPassword: 'wrong',
      })
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      services.customer.changeCustomerEmail({
        email,
        currentPassword: PASSWORD,
      })
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      services.customer.changeCustomerEmail({
        email: otherEmail,
        currentPassword: PASSWORD,
      })
    ).rejects.toMatchObject({ status: 409 })

    const newEmail = uniqueEmail()
    await expect(
      services.customer.changeCustomerEmail({
        email: newEmail,
        currentPassword: PASSWORD,
      })
    ).resolves.toMatchObject({ email: newEmail, isEmailVerified: false })
  })

  it('rejects customer calls from a guest session', async () => {
    const services = createServices()
    services.useToken(guestSession().accessToken)

    await expect(services.customer.getCurrentCustomer()).rejects.toMatchObject({
      status: 401,
    })
  })

  it('keeps the order history after the session that placed it ends', async () => {
    const services = createServices()
    const customerId = await registerVerified(uniqueEmail())
    const first = signIn(customerId)
    services.useToken(first.accessToken)
    const cart = await services.cart.createCart()
    const order = await services.paidOrder.place(cart.id)
    endSession(first.sessionId)

    services.useToken(signIn(customerId).accessToken)

    const history = await services.order.getOrders()
    expect(history.orders.map(({ id }) => id)).toEqual([order.id])
  })
})
