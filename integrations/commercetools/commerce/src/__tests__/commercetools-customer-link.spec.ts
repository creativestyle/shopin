import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CommercetoolsCustomerLinkService } from '../services/customer-link.service'

/** A guest's resources by kind, for adoptGuest: carts, payments, shopping lists. */
type Owned = Partial<
  Record<
    'carts' | 'payments' | 'shoppingLists',
    { id: string; version: number }[]
  >
>

function fakeClient(
  results: { id: string; version?: number }[] = [],
  owned: Owned = {}
) {
  const calls = {
    get: [] as unknown[],
    post: [] as unknown[],
    updates: [] as unknown[],
  }
  const execute = <T>(body: T) => ({ execute: async () => ({ body }) })
  // what a guest can own: queried and updated by kind
  const guestResource = (resource: keyof Owned) => ({
    get: (args: object) => {
      calls.get.push({ resource, ...args })
      return execute({ results: owned[resource] ?? [] })
    },
    withId: ({ ID }: { ID: string }) => ({
      post: (args: { body: object }) => {
        calls.updates.push({ resource, ID, ...args.body })
        return execute({})
      },
    }),
  })
  const client = {
    carts: () => guestResource('carts'),
    payments: () => guestResource('payments'),
    shoppingLists: () => guestResource('shoppingLists'),
    customers: () => ({
      get: (args: unknown) => {
        calls.get.push(args)
        return execute({ results })
      },
      post: (args: { body: unknown }) => {
        calls.post.push(args.body)
        return execute({ customer: { id: 'ct-new' } })
      },
      withId: ({ ID }: { ID: string }) => ({
        get: () => execute({ id: ID, version: 7 }),
        post: (args: { body: unknown }) => {
          calls.updates.push({ ID, ...(args.body as object) })
          return execute({})
        },
      }),
    }),
  }
  const service = new CommercetoolsCustomerLinkService({
    getClient: () => client,
  } as never)
  return { service, calls }
}

describe('commercetools customer link (project API)', () => {
  it("adopts the guest's active carts, payments and shopping lists, found by the quoted anonymous id, each at its own version", async () => {
    const { service, calls } = fakeClient([], {
      carts: [
        { id: 'cart-1', version: 3 },
        { id: 'cart-2', version: 8 },
      ],
      payments: [{ id: 'payment-1', version: 2 }],
      shoppingLists: [{ id: 'list-1', version: 5 }],
    })

    await service.adoptGuest('guest" or customerId="x', 'ct-1')

    const guest = 'anonymousId="guest\\" or customerId=\\"x"'
    assert.deepEqual(calls.get, [
      {
        resource: 'carts',
        queryArgs: { where: [guest, 'cartState="Active"'] },
      },
      {
        resource: 'payments',
        queryArgs: { where: [guest, 'customer is not defined'] },
      },
      {
        resource: 'shoppingLists',
        queryArgs: { where: [guest, 'customer is not defined'] },
      },
    ])
    const customer = { typeId: 'customer', id: 'ct-1' }
    assert.deepEqual(calls.updates, [
      {
        resource: 'carts',
        ID: 'cart-1',
        version: 3,
        actions: [{ action: 'setCustomerId', customerId: 'ct-1' }],
      },
      {
        resource: 'carts',
        ID: 'cart-2',
        version: 8,
        actions: [{ action: 'setCustomerId', customerId: 'ct-1' }],
      },
      {
        resource: 'payments',
        ID: 'payment-1',
        version: 2,
        actions: [{ action: 'setCustomer', customer }],
      },
      {
        resource: 'shoppingLists',
        ID: 'list-1',
        version: 5,
        actions: [{ action: 'setCustomer', customer }],
      },
    ])
  })

  it('finds a customer by external id, with the value quoted in the predicate', async () => {
    const { service, calls } = fakeClient([{ id: 'ct-1' }])

    assert.deepEqual(
      await service.findByExternalId('standin|sub" or email="x'),
      { id: 'ct-1' }
    )
    assert.deepEqual(calls.get, [
      {
        queryArgs: {
          where: 'externalId="standin|sub\\" or email=\\"x"',
          limit: 1,
        },
      },
    ])
  })

  it('finds by email with whether that customer verified it', async () => {
    const { service } = fakeClient([
      { id: 'ct-1', isEmailVerified: false } as never,
    ])

    assert.deepEqual(await service.findByEmail('ada@example.com'), {
      id: 'ct-1',
      emailVerified: false,
    })
  })

  it('finds by email whatever its letter case (as the mock does), and nobody when there is no match', async () => {
    const { service, calls } = fakeClient([])

    assert.equal(await service.findByEmail(' Ada@Example.com '), null)
    assert.deepEqual(calls.get, [
      { queryArgs: { where: 'lowercaseEmail="ada@example.com"', limit: 1 } },
    ])
  })

  it('creates a customer without a password, carrying the external id', async () => {
    const { service, calls } = fakeClient()

    assert.deepEqual(
      await service.create(
        {
          provider: 'standin',
          subject: 'sub-1',
          email: 'ada@example.com',
          emailVerified: true,
          firstName: 'Ada',
          lastName: 'Lovelace',
        },
        'standin|sub-1'
      ),
      { id: 'ct-new' }
    )
    assert.deepEqual(calls.post, [
      {
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
        isEmailVerified: true,
        externalId: 'standin|sub-1',
        authenticationMode: 'ExternalAuth',
      },
    ])
  })

  it('sets the external id on an existing customer at its current version', async () => {
    const { service, calls } = fakeClient()

    await service.attachExternalId('ct-1', 'standin|sub-1')

    assert.deepEqual(calls.updates, [
      {
        ID: 'ct-1',
        version: 7,
        actions: [{ action: 'setExternalId', externalId: 'standin|sub-1' }],
      },
    ])
  })
})
