import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import { randomUUID } from 'crypto'
import {
  CartService,
  CustomerService,
  OrderService,
  PaidOrderService,
} from '..'
import { CartPaymentService } from '../services/cart-payment.service'
import { enUsMockApi } from './create-cart-service'
import {
  MockSessionService,
  endSession,
  getSessionId,
  hashPassword,
  openSession,
  saveCustomer,
  signedIn,
  signedUp,
} from '@integrations/mock-core'

const PASSWORD = 'Secret123!'

function createServices() {
  let accessToken: string | undefined
  const sessions = new MockSessionService({
    getAccessToken: async () => accessToken,
  } as never)
  const logger = { setContext: mock.fn(), warn: mock.fn(), info: mock.fn() }
  const language = { getCurrentLanguage: () => 'en-US' }

  const cart = new CartService(
    language as never,
    logger as never,
    sessions,
    enUsMockApi
  )
  const paidOrder = new PaidOrderService(logger as never, enUsMockApi)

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
        assert.ok(order)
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
    assert.equal(await services.cart.getActiveCart(), null)

    services.useToken(signIn(customerId, guest.accessToken).accessToken)

    assert.partialDeepStrictEqual(await services.cart.getActiveCart(), {
      id: guestCart.id,
    })
  })

  it("copies the guest cart to the account at sign-up, and the guest's own joins it at sign-in counted once", async () => {
    const services = createServices()
    const guest = guestSession()
    services.useToken(guest.accessToken)
    const guestCart = await services.cart.createCart()
    await services.cart.addToCart(guestCart.id, 'p-1', '1', 2)
    const customerId = await registerVerified(uniqueEmail())

    signedUp(getSessionId(guest.accessToken)!, customerId)

    // the guest keeps their cart
    assert.partialDeepStrictEqual(await services.cart.getCart(guestCart.id), {
      lineItems: [{ productId: 'p-1', quantity: 2 }],
    })
    // another device: the account's first sign-in finds the copy
    services.useToken(signIn(customerId).accessToken)
    const copy = await services.cart.getActiveCart()
    assert.notEqual(copy?.id, guestCart.id)
    assert.partialDeepStrictEqual(copy, {
      lineItems: [{ productId: 'p-1', quantity: 2 }],
      itemCount: 2,
      // a cart like any other: it can ship to several addresses
      splittable: true,
    })
    // this device: the guest cart joins the copy, its line not counted twice
    services.useToken(signIn(customerId, guest.accessToken).accessToken)
    const active = await services.cart.getActiveCart()
    assert.equal(active?.id, copy?.id)
    assert.deepEqual(
      active?.lineItems.map(({ productId, quantity }) => [productId, quantity]),
      [['p-1', 2]]
    )
  })

  it('keeps every piece of a product the guest added twice, in the copy and after the sign-in that joins them', async () => {
    const services = createServices()
    const guest = guestSession()
    services.useToken(guest.accessToken)
    const guestCart = await services.cart.createCart()
    await services.cart.addToCart(guestCart.id, 'p-1', '1')
    await services.cart.addToCart(guestCart.id, 'p-1', '1')
    const customerId = await registerVerified(uniqueEmail())

    signedUp(getSessionId(guest.accessToken)!, customerId)

    services.useToken(signIn(customerId).accessToken)
    const pieces = async () =>
      (await services.cart.getActiveCart())?.lineItems.map(
        ({ productId, quantity }) => [productId, quantity]
      )
    assert.deepEqual(await pieces(), [['p-1', 2]])
    services.useToken(signIn(customerId, guest.accessToken).accessToken)
    assert.deepEqual(await pieces(), [['p-1', 2]])
  })

  it('copies no empty guest cart at sign-up', async () => {
    const services = createServices()
    const guest = guestSession()
    services.useToken(guest.accessToken)
    await services.cart.createCart()
    const customerId = await registerVerified(uniqueEmail())

    signedUp(getSessionId(guest.accessToken)!, customerId)

    services.useToken(signIn(customerId).accessToken)
    assert.equal(await services.cart.getActiveCart(), null)
  })

  it('merges the guest cart into the customer cart at sign-in, keeping the higher quantity of a shared line', async () => {
    const services = createServices()
    const customerId = await registerVerified(uniqueEmail())
    services.useToken(signIn(customerId).accessToken)
    const customerCart = await services.cart.createCart()
    const { version } = await services.cart.addToCart(
      customerCart.id,
      'p-1',
      '1'
    )

    const guest = guestSession()
    services.useToken(guest.accessToken)
    const guestCart = await services.cart.createCart()
    await services.cart.addToCart(guestCart.id, 'p-1', '1', 2)
    await services.cart.addToCart(guestCart.id, 'p-2', '2')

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
    const order = await services.paidOrder.place(cart.id)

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

  it("filters the customer's own orders by number and status, page by page", async () => {
    const services = createServices()
    const customerId = await registerVerified(uniqueEmail())
    services.useToken(signIn(customerId).accessToken)
    const placed = []
    for (let i = 0; i < 3; i++) {
      const cart = await services.cart.createCart()
      await services.cart.addToCart(cart.id, 'p-1')
      placed.push(await services.paidOrder.place(cart.id))
    }
    const [first, second] = placed

    assert.equal(new Set(placed.map((o) => o.orderNumber)).size, 3)
    const byNumber = await services.order.getOrders({
      orderNumber: first!.orderNumber,
    })
    assert.deepEqual(
      byNumber.orders.map(({ id }) => id),
      [first!.id]
    )
    assert.equal(byNumber.total, 1)
    // The list shows the order's own number, not its id
    assert.partialDeepStrictEqual(
      await services.order.getOrders({ orderNumber: second!.id }),
      { orders: [], total: 0 }
    )
    assert.partialDeepStrictEqual(
      await services.order.getOrders({
        orderNumber: first!.orderNumber,
        status: 'Open',
      }),
      { total: 1 }
    )
    assert.partialDeepStrictEqual(
      await services.order.getOrders({ status: 'Cancelled' }),
      { orders: [], total: 0 }
    )
    const page = await services.order.getOrders({
      status: 'Open',
      limit: 1,
      offset: 1,
    })
    assert.deepEqual(
      { ids: page.orders.map(({ id }) => id), total: page.total },
      { ids: [second!.id], total: 3 }
    )
    assert.partialDeepStrictEqual(page, { limit: 1, offset: 1 })

    services.useToken(signIn(await registerVerified(uniqueEmail())).accessToken)
    assert.partialDeepStrictEqual(
      await services.order.getOrders({ orderNumber: first!.orderNumber }),
      { orders: [], total: 0 }
    )
  })

  it('answers not found for an order another owner placed', async () => {
    const services = createServices()
    services.useToken(guestSession().accessToken)
    const cart = await services.cart.createCart()
    await services.cart.addToCart(cart.id, 'p-1')
    const order = await services.paidOrder.place(cart.id)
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
    const order = await services.paidOrder.place(cart.id)
    endSession(first.sessionId)

    services.useToken(signIn(customerId).accessToken)

    const history = await services.order.getOrders()
    assert.deepEqual(
      history.orders.map(({ id }) => id),
      [order.id]
    )
  })
})
