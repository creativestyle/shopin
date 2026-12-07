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
    expect(body).toMatchObject({ id: ME.customerId, email: 'ada@example.com' })
  })

  it.each([...RESOURCES, ['orders', 'their-order', {}, ME]] as const)(
    "%s: another owner's id answers 404",
    async (resource, theirId) => {
      const me = ownerScopedClient(
        fakeProject().server,
        ME
      ).me() as never as Record<
        string,
        () => {
          withId(id: { ID: string }): { get(): { execute(): Promise<unknown> } }
        }
      >
      await expect(
        me[resource]!().withId({ ID: theirId }).get().execute()
      ).rejects.toMatchObject({ statusCode: 404 })
    }
  )

  it.each(RESOURCES)(
    "%s: an update or delete of another owner's id is refused before any write",
    async (resource, theirId) => {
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

      await expect(
        api.post!({ body: { version: 1, actions: [] } }).execute()
      ).rejects.toMatchObject({ statusCode: 404 })
      await expect(api.delete!().execute()).rejects.toMatchObject({
        statusCode: 404,
      })
      expect(writes).toEqual([])
    }
  )

  it.each(RESOURCES)(
    '%s: created with the session owner, whatever the body names, and no store (as with me())',
    async (resource, _id, forged, owner) => {
      const { server } = fakeProject()
      const me = ownerScopedClient(server, ME).me() as never as Record<
        string,
        () => { post(a: unknown): { execute(): Promise<{ body: unknown }> } }
      >

      const { body } = await me[resource]!()
        .post({ body: { name: 'x', ...forged, anonymousId: 'forged' } })
        .execute()

      expect(body).toEqual({ name: 'x', ...owner })
    }
  )

  it.each([
    ['carts', 'my-cart', 'setCustomerId'],
    ['carts', 'my-cart', 'setAnonymousId'],
    ['shoppingLists', 'my-list', 'setCustomer'],
    ['payments', 'my-payment', 'setCustomer'],
  ] as const)(
    '%s: %s is refused, even on its own resource',
    async (resource, id, action) => {
      const { server, writes } = fakeProject()
      const me = ownerScopedClient(server, ME).me() as never as Record<
        string,
        () => {
          withId(i: { ID: string }): {
            post(a: unknown): { execute(): Promise<unknown> }
          }
        }
      >

      await expect(
        me[resource]!()
          .withId({ ID: id })
          .post({ body: { version: 1, actions: [{ action }] } })
          .execute()
      ).rejects.toMatchObject({ statusCode: 400 })
      expect(writes).toEqual([])
    }
  )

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
  it.each([
    ['carts', 'my-cart', 'setCustomerGroup'],
    ['carts', 'my-cart', 'setLineItemPrice'],
    ['orders', 'my-order', 'changeOrderState'],
    ['shoppingLists', 'my-list', 'setKey'],
    ['payments', 'my-payment', 'addTransaction'],
  ] as const)(
    '%s: %s is not an action commerce sends, so it is refused',
    async (resource, id, action) => {
      const { server, writes } = fakeProject()

      await expect(
        resources(server)[resource]!()
          .withId({ ID: id })
          .post({ body: { version: 1, actions: [{ action }] } })
          .execute()
      ).rejects.toMatchObject({ statusCode: 400 })
      expect(writes).toEqual([])
    }
  )

  it.each([
    'setExternalId',
    'setStores',
    'setAuthenticationMode',
    'setCustomerGroup',
  ])('the customer: %s is refused', async (action) => {
    const { server, writes } = fakeProject()

    await expect(
      Promise.resolve().then(() =>
        ownerScopedClient(server, ME)
          .me()
          .post({ body: { version: 3, actions: [{ action } as never] } })
          .execute()
      )
    ).rejects.toMatchObject({ statusCode: 400 })
    expect(writes).toEqual([])
  })

  it.each([
    ['carts', 'my-cart', 'addLineItem'],
    ['carts', 'my-cart', 'setCustomType'],
    ['carts', 'my-cart', 'setCustomField'],
    ['shoppingLists', 'my-list', 'removeLineItem'],
    ['payments', 'my-payment', 'changeAmountPlanned'],
  ] as const)(
    '%s: %s, which commerce sends, goes through',
    async (resource, id, action) => {
      const { server, writes } = fakeProject()

      await resources(server)[resource]!()
        .withId({ ID: id })
        .post({ body: { version: 1, actions: [{ action }] } })
        .execute()
      expect(writes).toEqual([`${resource}/${id}`])
    }
  )

  it('lists only the session owner’s resources', async () => {
    const { server, queries } = fakeProject()
    await ownerScopedClient(server, ME)
      .me()
      .carts()
      .get({ queryArgs: { where: 'cartState="Active"' } })
      .execute()

    expect(queries).toEqual([
      {
        queryArgs: {
          where: ['customerId="stand-in-customer"', 'cartState="Active"'],
        },
      },
    ])
  })

  it.each([
    ['carts', 'customerId is not defined'],
    ['shoppingLists', 'customer is not defined'],
  ] as const)(
    "a guest's %s are those no customer has, as for a single read",
    async (resource, noCustomer) => {
      const { server, queries } = fakeProject()
      const me = ownerScopedClient(server, { anonymousId: 'guest-1' }).me()

      await (
        me[resource]() as unknown as {
          get(a?: object): { execute(): Promise<unknown> }
        }
      )
        .get()
        .execute()

      expect(queries).toEqual([
        { queryArgs: { where: [`anonymousId="guest-1" and ${noCustomer}`] } },
      ])
    }
  )

  it("orders only the session owner's cart", async () => {
    const { server, writes } = fakeProject()
    const orders = ownerScopedClient(server, ME).me().orders()

    await expect(
      orders.post({ body: { id: 'their-cart', version: 1 } }).execute()
    ).rejects.toMatchObject({ statusCode: 404 })
    await orders.post({ body: { id: 'my-cart', version: 1 } }).execute()
    expect(writes).toEqual(['orders+'])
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

    expect(queries).toContainEqual([
      'orders+',
      { expand: ['lineItems[*].variant'] },
    ])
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
    await expect(
      guest.carts().withId({ ID: 'guest-cart' }).get().execute()
    ).resolves.toBeDefined()
    await expect(
      guest.carts().withId({ ID: 'adopted-cart' }).get().execute()
    ).rejects.toMatchObject({ statusCode: 404 })
    await expect(
      guest.orders().withId({ ID: 'adopted-order' }).get().execute()
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('a guest (anonymous id) has no customer to read or change', async () => {
    const guest = ownerScopedClient(fakeProject().server, {
      anonymousId: 'anon-1',
    }).me()

    expect(() => guest.get()).toThrow(
      expect.objectContaining({ statusCode: 401 })
    )
  })

  it('exposes me(), shipping methods and published products only: no other project endpoint is reachable', () => {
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
    ]) {
      expect(client[endpoint]).toBeUndefined()
    }
    expect(typeof client.me).toBe('function')
    expect(typeof client.shippingMethods).toBe('function')
  })

  it("lists shipping methods only for the session owner's cart: another's answers 404 before the request", async () => {
    const { server, queries } = fakeProject()
    const shippingMethods = () =>
      ownerScopedClient(server, ME).shippingMethods().matchingCart()

    await expect(
      shippingMethods()
        .get({ queryArgs: { cartId: 'their-cart' } })
        .execute()
    ).rejects.toMatchObject({ statusCode: 404 })
    expect(queries).toEqual([])

    await shippingMethods()
      .get({ queryArgs: { cartId: 'my-cart' } })
      .execute()
    expect(queries).toEqual([
      ['shippingMethods', { queryArgs: { cartId: 'my-cart' } }],
    ])
  })
})
