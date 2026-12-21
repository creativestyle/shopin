import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { UserClientService } from '../client/user-client.service'
import { ownerScopedClient } from '../client/owner-scoped-client'

type Doc = Record<string, unknown> & { id: string }
const ME = { customerId: 'stand-in-customer' }
const OTHER = { customerId: 'someone-else' }
const ref = (id: string) => ({ typeId: 'customer', id })

/** The project API, in memory: every call is recorded, so a write that should not happen is visible. */
function fakeProject() {
  const writes: string[] = []
  const queries: unknown[] = []
  const store: Record<string, Doc[]> = {
    carts: [
      { id: 'my-cart', version: 1, ...ME },
      { id: 'their-cart', version: 1, ...OTHER },
    ],
    orders: [
      { id: 'my-order', ...ME },
      { id: 'their-order', ...OTHER },
    ],
    shoppingLists: [
      { id: 'my-list', customer: ref(ME.customerId) },
      { id: 'their-list', customer: ref(OTHER.customerId) },
    ],
    payments: [
      { id: 'my-payment', customer: ref(ME.customerId) },
      { id: 'their-payment', customer: ref(OTHER.customerId) },
    ],
    customers: [{ id: ME.customerId, version: 3, email: 'ada@example.com' }],
  }
  const run = (body: unknown) => ({ execute: async () => ({ body }) })
  const api = (name: string) => ({
    withId: ({ ID }: { ID: string }) => ({
      get: () => run(store[name]!.find((d) => d.id === ID)),
      post: (args: unknown) => {
        writes.push(`${name}/${ID}`)
        return run(args)
      },
      delete: () => {
        writes.push(`delete ${name}/${ID}`)
        return run({})
      },
    }),
    get: (args: unknown) => {
      queries.push(args)
      return run({ results: [] })
    },
    post: (args: { body: Doc; queryArgs?: unknown }) => {
      writes.push(`${name}+`)
      if (args.queryArgs) {
        queries.push([`${name}+`, args.queryArgs])
      }
      return run(args.body)
    },
    password: () => ({
      post: (args: unknown) => {
        writes.push('password')
        return run(args)
      },
    }),
  })
  const server = {
    ...Object.fromEntries(
      Object.keys(store).map((name) => [name, () => api(name)])
    ),
    shippingMethods: () => ({
      matchingCart: () => ({
        get: (args: unknown) => {
          queries.push(['shippingMethods', args])
          return run({ results: [] })
        },
      }),
      matchingCartLocation: () => ({
        get: (args: unknown) => {
          queries.push(['shippingMethodsAt', args])
          return run({ results: [] })
        },
      }),
    }),
  }
  return { server: server as never, writes, queries, store }
}

const RESOURCES = [
  ['carts', 'their-cart', { customerId: OTHER.customerId }, ME],
  [
    'shoppingLists',
    'their-list',
    { customer: ref(OTHER.customerId) },
    { customer: ref(ME.customerId) },
  ],
  [
    'payments',
    'their-payment',
    { customer: ref(OTHER.customerId) },
    { customer: ref(ME.customerId) },
  ],
] as const

describe('commercetools commerce for a customer signed in elsewhere (project API)', () => {
  it('routes the session owner through the project API: UserClientService hands out the facade', async () => {
    const { server } = fakeProject()
    const userClient = new UserClientService(
      {} as never,
      { getAccessToken: async () => undefined } as never,
      { getClient: () => server } as never,
      { getOwner: async () => ME }
    )

    const { body } = await (await userClient.getClient()).me().get().execute()
    assert.partialDeepStrictEqual(body, {
      id: ME.customerId,
      email: 'ada@example.com',
    })
  })

  for (const [resource, theirId] of [
    ...RESOURCES,
    ['orders', 'their-order', {}, ME],
  ] as const) {
    it(`${resource}: another owner's id answers 404`, async () => {
      const me = ownerScopedClient(
        fakeProject().server,
        ME
      ).me() as never as Record<
        string,
        () => {
          withId(id: { ID: string }): { get(): { execute(): Promise<unknown> } }
        }
      >
      await assert.rejects(
        me[resource]!().withId({ ID: theirId }).get().execute(),
        { statusCode: 404 }
      )
    })
  }

  for (const [resource, theirId] of RESOURCES) {
    it(`${resource}: an update or delete of another owner's id is refused before any write`, async () => {
      const { server, writes } = fakeProject()
      const me = ownerScopedClient(server, ME).me() as never as Record<
        string,
        () => never
      >
      const api = (
        me[resource]!() as {
          withId(id: {
            ID: string
          }): Record<string, (a?: unknown) => { execute(): Promise<unknown> }>
        }
      ).withId({ ID: theirId })

      await assert.rejects(
        api.post!({ body: { version: 1, actions: [] } }).execute(),
        { statusCode: 404 }
      )
      await assert.rejects(api.delete!().execute(), {
        statusCode: 404,
      })
      assert.deepEqual(writes, [])
    })
  }

  for (const [resource, , forged, owner] of RESOURCES) {
    it(`${resource}: created with the session owner, whatever the body names, and no store (as with me())`, async () => {
      const { server } = fakeProject()
      const me = ownerScopedClient(server, ME).me() as never as Record<
        string,
        () => { post(a: unknown): { execute(): Promise<{ body: unknown }> } }
      >

      const { body } = await me[resource]!()
        .post({ body: { name: 'x', ...forged, anonymousId: 'forged' } })
        .execute()

      assert.deepEqual(body, { name: 'x', ...owner })
    })
  }

  for (const [resource, id, action] of [
    ['carts', 'my-cart', 'setCustomerId'],
    ['carts', 'my-cart', 'setAnonymousId'],
    ['shoppingLists', 'my-list', 'setCustomer'],
    ['payments', 'my-payment', 'setCustomer'],
  ] as const) {
    it(`${resource}: ${id} is refused, even on its own resource`, async () => {
      const { server, writes } = fakeProject()
      const me = ownerScopedClient(server, ME).me() as never as Record<
        string,
        () => {
          withId(i: { ID: string }): {
            post(a: unknown): { execute(): Promise<unknown> }
          }
        }
      >

      await assert.rejects(
        me[resource]!()
          .withId({ ID: id })
          .post({ body: { version: 1, actions: [{ action }] } })
          .execute(),
        { statusCode: 400 }
      )
      assert.deepEqual(writes, [])
    })
  }

  /** me() as a map of resources, for the tables below. */
  const resources = (server: never) =>
    ownerScopedClient(server, ME).me() as never as Record<
      string,
      () => {
        withId(i: { ID: string }): {
          post(a: unknown): { execute(): Promise<unknown> }
        }
      }
    >

  // Actions the project API takes but me() does not: only what the services send passes
  for (const [resource, id, action] of [
    ['carts', 'my-cart', 'setCustomerGroup'],
    ['carts', 'my-cart', 'setLineItemPrice'],
    ['orders', 'my-order', 'changeOrderState'],
    ['shoppingLists', 'my-list', 'setKey'],
    ['payments', 'my-payment', 'addTransaction'],
  ] as const) {
    it(`${resource}: ${id} is not an action commerce sends, so it is refused`, async () => {
      const { server, writes } = fakeProject()

      await assert.rejects(
        resources(server)[resource]!()
          .withId({ ID: id })
          .post({ body: { version: 1, actions: [{ action }] } })
          .execute(),
        { statusCode: 400 }
      )
      assert.deepEqual(writes, [])
    })
  }

  for (const action of [
    'setExternalId',
    'setStores',
    'setAuthenticationMode',
    'setCustomerGroup',
  ]) {
    it(`the customer: ${action} is refused`, async () => {
      const { server, writes } = fakeProject()

      await assert.rejects(
        Promise.resolve().then(() =>
          ownerScopedClient(server, ME)
            .me()
            .post({ body: { version: 3, actions: [{ action } as never] } })
            .execute()
        ),
        { statusCode: 400 }
      )
      assert.deepEqual(writes, [])
    })
  }

  for (const [resource, id, action] of [
    ['carts', 'my-cart', 'addLineItem'],
    ['carts', 'my-cart', 'setCustomType'],
    ['carts', 'my-cart', 'setCustomField'],
    ['carts', 'my-cart', 'addItemShippingAddress'],
    ['carts', 'my-cart', 'removeItemShippingAddress'],
    ['carts', 'my-cart', 'setLineItemShippingDetails'],
    ['shoppingLists', 'my-list', 'removeLineItem'],
    ['payments', 'my-payment', 'changeAmountPlanned'],
  ] as const) {
    it(`${resource}: ${id}, which commerce sends, goes through`, async () => {
      const { server, writes } = fakeProject()

      await resources(server)[resource]!()
        .withId({ ID: id })
        .post({ body: { version: 1, actions: [{ action }] } })
        .execute()
      assert.deepEqual(writes, [`${resource}/${id}`])
    })
  }

  it('lists only the session owner’s resources', async () => {
    const { server, queries } = fakeProject()
    await ownerScopedClient(server, ME)
      .me()
      .carts()
      .get({ queryArgs: { where: 'cartState="Active"' } })
      .execute()

    assert.deepEqual(queries, [
      {
        queryArgs: {
          where: ['customerId="stand-in-customer"', 'cartState="Active"'],
        },
      },
    ])
  })

  for (const [resource, noCustomer] of [
    ['carts', 'customerId is not defined'],
    ['shoppingLists', 'customer is not defined'],
  ] as const) {
    it(`a guest's ${resource} are those no customer has, as for a single read`, async () => {
      const { server, queries } = fakeProject()
      const me = ownerScopedClient(server, { anonymousId: 'guest-1' }).me()

      await (
        me[resource]() as unknown as {
          get(a?: object): { execute(): Promise<unknown> }
        }
      )
        .get()
        .execute()

      assert.deepEqual(queries, [
        { queryArgs: { where: [`anonymousId="guest-1" and ${noCustomer}`] } },
      ])
    })
  }

  it("orders only the session owner's cart", async () => {
    const { server, writes } = fakeProject()
    const orders = ownerScopedClient(server, ME).me().orders()

    await assert.rejects(
      orders.post({ body: { id: 'their-cart', version: 1 } }).execute(),
      { statusCode: 404 }
    )
    await orders.post({ body: { id: 'my-cart', version: 1 } }).execute()
    assert.deepEqual(writes, ['orders+'])
  })

  it('creates the order with the expansions the order service asks for', async () => {
    const { server, queries } = fakeProject()

    await ownerScopedClient(server, ME)
      .me()
      .orders()
      .post({
        body: { id: 'my-cart', version: 1 },
        queryArgs: { expand: ['lineItems[*].variant'] },
      } as never)
      .execute()

    assert.ok(
      queries.some((query) =>
        isDeepStrictEqual(query, [
          'orders+',
          { expand: ['lineItems[*].variant'] },
        ])
      )
    )
  })

  it('a cart adopted at sign-in, or an order made from it, is not readable with the old anonymous id', async () => {
    const { server, store } = fakeProject()
    const guest = ownerScopedClient(server, { anonymousId: 'anon-1' }).me()
    store.carts!.push(
      { id: 'guest-cart', anonymousId: 'anon-1' },
      { id: 'adopted-cart', anonymousId: 'anon-1', customerId: ME.customerId }
    )
    store.orders!.push({
      id: 'adopted-order',
      anonymousId: 'anon-1',
      customerId: ME.customerId,
    })

    // the guest's own, not yet adopted cart is readable
    assert.notEqual(
      await guest.carts().withId({ ID: 'guest-cart' }).get().execute(),
      undefined
    )
    await assert.rejects(
      guest.carts().withId({ ID: 'adopted-cart' }).get().execute(),
      { statusCode: 404 }
    )
    await assert.rejects(
      guest.orders().withId({ ID: 'adopted-order' }).get().execute(),
      { statusCode: 404 }
    )
  })

  it('a guest (anonymous id) has no customer to read or change', async () => {
    const guest = ownerScopedClient(fakeProject().server, {
      anonymousId: 'anon-1',
    }).me()

    assert.throws(() => guest.get(), { statusCode: 401 })
  })

  it('exposes me() and shipping methods only: no other project endpoint is reachable', () => {
    const client = ownerScopedClient(
      fakeProject().server,
      ME
    ) as unknown as Record<string, unknown>

    for (const endpoint of [
      'carts',
      'orders',
      'customers',
      'payments',
      'shoppingLists',
      'productProjections',
    ]) {
      assert.equal(client[endpoint], undefined)
    }
    assert.equal(typeof client.me, 'function')
    assert.equal(typeof client.shippingMethods, 'function')
  })

  it("lists shipping methods only for the session owner's cart: another's answers 404 before the request", async () => {
    const { server, queries } = fakeProject()
    const shippingMethods = () =>
      ownerScopedClient(server, ME).shippingMethods().matchingCart()

    await assert.rejects(
      shippingMethods()
        .get({ queryArgs: { cartId: 'their-cart' } })
        .execute(),
      { statusCode: 404 }
    )
    assert.deepEqual(queries, [])

    await shippingMethods()
      .get({ queryArgs: { cartId: 'my-cart' } })
      .execute()
    assert.deepEqual(queries, [
      ['shippingMethods', { queryArgs: { cartId: 'my-cart' } }],
    ])
  })

  it("lists a Multiple cart's methods for an address only for the session owner's cart", async () => {
    const { server, queries } = fakeProject()
    const shippingMethods = () =>
      ownerScopedClient(server, ME).shippingMethods().matchingCartLocation()

    await assert.rejects(
      shippingMethods()
        .get({ queryArgs: { cartId: 'their-cart', country: 'DE' } })
        .execute(),
      { statusCode: 404 }
    )
    assert.deepEqual(queries, [])

    await shippingMethods()
      .get({ queryArgs: { cartId: 'my-cart', country: 'DE' } })
      .execute()
    assert.deepEqual(queries, [
      [
        'shippingMethodsAt',
        { queryArgs: { cartId: 'my-cart', country: 'DE' } },
      ],
    ])
  })
})
