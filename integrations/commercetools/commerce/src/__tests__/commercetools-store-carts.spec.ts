// Carts and orders belong to the language's Store: the services over the real client, which answers from a fake project
// that, like commercetools, keeps each Store's carts apart.
import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger, NotFoundException } from '@nestjs/common'
import type { ConfigService } from '@nestjs/config'
import { ServerClientService } from '@integrations/commercetools-core'
import type { CommerceOwner } from '@core/contracts/core/request-providers'
import { CartPaymentService, CartService } from '..'
import { ownerScopedClient } from '../client/owner-scoped-client'
import { CommercetoolsStores } from '../config/stores'
import { PaidOrderService } from '../services/paid-order.service'
import {
  DEFAULT_WORLD,
  FAKE_ENV,
  fakeCommercetools,
} from './support/fake-commercetools'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  mock.restoreAll()
})

type Language = 'en-US' | 'de-DE'
const address = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  streetName: 'Main Street',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
}

/** One project: `as` gives the cart services of a language, for a shopper signed in with commercetools or an `owner`. */
function project(world = DEFAULT_WORLD) {
  const fake = fakeCommercetools(world)
  // the client takes the global fetch when it is built
  globalThis.fetch = fake.fetch
  const read = (key: string) => FAKE_ENV[key]
  const config = { get: read, getOrThrow: read } as ConfigService
  const server = new ServerClientService(config)
  const storeKeys = { 'en-US': 'us-store', 'de-DE': 'eu-store' }
  const stores = new CommercetoolsStores({ storeKeys }, config, server)
  const as = (language: Language, owner?: CommerceOwner) => {
    const client = owner
      ? ownerScopedClient(server.getClient(), owner)
      : server.getClient()
    const user = { getClient: async () => client } as never
    const provider = { getCurrentLanguage: () => language }
    const cart = new CartService(user, server, provider, stores)
    return {
      cart,
      payment: new CartPaymentService(user, cart, provider, server),
    }
  }
  const sent = () =>
    fake.requests.map(({ method, path }) => `${method} ${path}`)
  const writes = () => sent().filter((request) => request.startsWith('POST'))
  return { as, sent, writes, server }
}

describe("commercetools carts belong to the language's Store", () => {
  for (const [language, store] of [
    ['en-US', 'us-store'],
    ['de-DE', 'eu-store'],
  ] as const) {
    it(`makes, reads, changes and lists the carts of ${language} in ${store}`, async () => {
      const { as, sent } = project()
      const { cart, payment } = as(language)

      const { id } = await cart.createCart()
      await cart.getCart(id)
      await cart.setBillingAddress(id, address)
      await payment.getPaymentAttempts(id)
      assert.equal((await cart.getActiveCart())?.id, id)

      const requests = sent().filter((request) => /\/carts\b/.test(request))
      assert.ok(requests.length >= 5, 'a cart request for each call above')
      const inStore = ` /in-store/key=${store}/`
      assert.deepEqual(
        requests.filter((request) => !request.includes(inStore)),
        [],
        'no cart request leaves the Store'
      )
    })
  }

  for (const [what, use] of [
    ['shown', ({ cart }, id) => cart.getCart(id)],
    ['changed', ({ cart }, id) => cart.setBillingAddress(id, address)],
    ['paid for', ({ payment }, id) => payment.getPaymentAttempts(id)],
    ['offered delivery', ({ cart }, id) => cart.getShippingMethods(id)],
  ] as [
    string,
    (
      shopper: ReturnType<ReturnType<typeof project>['as']>,
      id: string
    ) => Promise<unknown>,
  ][]) {
    it(`a cart of another Store is not ${what}: not found, and it stays as it was`, async () => {
      const { as } = project()
      const { id, version } = await as('en-US').cart.createCart()

      await assert.rejects(use(as('de-DE'), id), NotFoundException)

      const back = await as('en-US').cart.getCart(id)
      assert.deepEqual([back.id, back.version], [id, version])
    })
  }

  it('a cart made before carts had a Store is not found in any', async () => {
    const { as, server } = project()
    const { body } = await server
      .getClient()
      .me()
      .carts()
      .post({ body: { currency: 'USD' } })
      .execute()

    await assert.rejects(as('en-US').cart.getCart(body.id), NotFoundException)
  })

  it('a first add under a key that names no Store fails naming key and language, before a cart is made', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    const missing = {
      id: 'missing',
      key: 'eu-store',
      selections: [],
      failsWith: 404 as const,
    }
    const { as, writes } = project({ ...DEFAULT_WORLD, stores: [missing] })

    // the BFF makes the cart before it adds to it
    await assert.rejects(as('de-DE').cart.createCart(), {
      message: 'commercetools Store "eu-store" for "de-DE" could not be read',
    })
    assert.deepEqual(writes(), [])
  })

  it('a first add while the Store cannot be read still makes the cart, in that Store', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    const failing = {
      id: 'failing',
      key: 'eu-store',
      selections: [],
      failsWith: 500 as const,
    }
    const { as, writes } = project({ ...DEFAULT_WORLD, stores: [failing] })

    assert.ok((await as('de-DE').cart.createCart()).id)
    assert.deepEqual(writes(), ['POST /in-store/key=eu-store/me/carts'])
  })

  it("each language's active cart is its own Store's", async () => {
    const { as } = project()
    const us = await as('en-US').cart.createCart()
    const eu = await as('de-DE').cart.createCart()

    assert.equal((await as('en-US').cart.getActiveCart())?.id, us.id)
    assert.equal((await as('de-DE').cart.getActiveCart())?.id, eu.id)
  })
})

describe('commercetools Store carts of a shopper signed in elsewhere', () => {
  const ME = { customerId: 'me' }

  it("go through the Store's carts of the project API, made for the session's owner", async () => {
    const { as, writes } = project()

    const { id } = await as('de-DE', ME).cart.createCart()

    assert.equal((await as('de-DE', ME).cart.getCart(id)).id, id)
    assert.deepEqual(writes(), ['POST /in-store/key=eu-store/carts'])
    await assert.rejects(as('en-US', ME).cart.getCart(id), NotFoundException)
  })

  for (const other of [{ customerId: 'other' }, { anonymousId: 'guest' }]) {
    it(`refuse ${JSON.stringify(other)}'s cart of the same Store, read or changed, before any write`, async () => {
      const { as, writes } = project()
      const { id } = await as('de-DE', other).cart.createCart()
      const { cart } = as('de-DE', ME)

      await assert.rejects(cart.getCart(id), NotFoundException)
      // pinned to a version, so the write itself is what is refused
      await assert.rejects(
        cart.updateCartWithActions(
          id,
          [{ action: 'setBillingAddress', address }],
          false,
          1
        ),
        { statusCode: 404 }
      )

      assert.equal(writes().length, 1, "the other shopper's create only")
    })
  }
})

describe("commercetools PaidOrderService orders in the cart's own Store", () => {
  const amount = { regularPriceInCents: 0, currency: 'EUR', fractionDigits: 2 }

  /** The order of a paid cart settled while the shop is in en-US: the Stores asked for, and the project's own orders */
  async function orderPosts(store?: { typeId: 'store'; key: string }) {
    const execute = (body: unknown) => ({ execute: async () => ({ body }) })
    const total = { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 }
    const attempt = { version: 1, interfaceId: 'psp-1' }
    const cart = {
      id: 'cart-1',
      version: 7,
      store,
      totalPrice: total,
      lineItems: [],
      paymentInfo: {
        payments: [{ typeId: 'payment', id: 'ct-pay-1', obj: attempt }],
      },
    }
    const order = {
      id: 'order-1',
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      orderState: 'Open',
      totalPrice: total,
      lineItems: [],
    }
    const inProject = mock.fn(() => execute(order))
    const inStore = mock.fn<(store: unknown) => unknown>(() => ({
      orders: () => ({ post: () => execute(order) }),
    }))
    const client = {
      carts: () => ({ withId: () => ({ get: () => execute(cart) }) }),
      payments: () => ({ withId: () => ({ post: () => execute({}) }) }),
      orders: () => ({ post: inProject }),
      inStoreKeyWithStoreKeyValue: inStore,
    }
    const service = new PaidOrderService({ getClient: () => client } as never, {
      getCurrentLanguage: () => 'en-US',
    })
    const paid = { id: 'psp-1', amount, status: 'paid' as const }
    assert.equal((await service.createOrder('cart-1', paid))?.id, 'order-1')
    return {
      stores: inStore.mock.calls.map((c) => c.arguments[0]),
      inProject: inProject.mock.callCount(),
    }
  }

  it('whatever the language it is settled in', async () => {
    assert.deepEqual(await orderPosts({ typeId: 'store', key: 'eu-store' }), {
      stores: [{ storeKey: 'eu-store' }],
      inProject: 0,
    })
  })

  it('and a cart without a Store through the project, as a payment open at the update is', async () => {
    assert.deepEqual(await orderPosts(), { stores: [], inProject: 1 })
  })
})
