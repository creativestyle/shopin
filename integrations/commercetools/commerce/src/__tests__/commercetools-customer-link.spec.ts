import { CommercetoolsCustomerLinkService } from '../services/customer-link.service'

function fakeClient(results: { id: string; version?: number }[] = []) {
  const calls = {
    get: [] as unknown[],
    post: [] as unknown[],
    updates: [] as unknown[],
  }
  const execute = <T>(body: T) => ({ execute: async () => ({ body }) })
  const client = {
    carts: () => ({
      get: (args: unknown) => {
        calls.get.push(args)
        return execute({ results })
      },
      withId: ({ ID }: { ID: string }) => ({
        post: (args: { body: unknown }) => {
          calls.updates.push({ ID, ...(args.body as object) })
          return execute({})
        },
      }),
    }),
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
  it("adopts the guest's active carts, found by the quoted anonymous id, each at its own version", async () => {
    const { service, calls } = fakeClient([
      { id: 'cart-1', version: 3 },
      { id: 'cart-2', version: 8 },
    ])

    await service.adoptGuest('guest" or customerId="x', 'ct-1')

    expect(calls.get).toEqual([
      {
        queryArgs: {
          where: [
            'anonymousId="guest\\" or customerId=\\"x"',
            'cartState="Active"',
          ],
        },
      },
    ])
    expect(calls.updates).toEqual([
      {
        ID: 'cart-1',
        version: 3,
        actions: [{ action: 'setCustomerId', customerId: 'ct-1' }],
      },
      {
        ID: 'cart-2',
        version: 8,
        actions: [{ action: 'setCustomerId', customerId: 'ct-1' }],
      },
    ])
  })

  it('finds a customer by external id, with the value quoted in the predicate', async () => {
    const { service, calls } = fakeClient([{ id: 'ct-1' }])

    await expect(
      service.findByExternalId('standin|sub" or email="x')
    ).resolves.toEqual({ id: 'ct-1' })
    expect(calls.get).toEqual([
      {
        queryArgs: {
          where: 'externalId="standin|sub\\" or email=\\"x"',
          limit: 1,
        },
      },
    ])
  })

  it('finds by email, and nobody when there is no match', async () => {
    const { service, calls } = fakeClient([])

    await expect(service.findByEmail('ada@example.com')).resolves.toBeNull()
    expect(calls.get).toEqual([
      { queryArgs: { where: 'email="ada@example.com"', limit: 1 } },
    ])
  })

  it('creates a customer without a password, carrying the external id', async () => {
    const { service, calls } = fakeClient()

    await expect(
      service.create(
        {
          provider: 'standin',
          subject: 'sub-1',
          email: 'ada@example.com',
          emailVerified: true,
          firstName: 'Ada',
          lastName: 'Lovelace',
        },
        'standin|sub-1'
      )
    ).resolves.toEqual({ id: 'ct-new' })
    expect(calls.post).toEqual([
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

    expect(calls.updates).toEqual([
      {
        ID: 'ct-1',
        version: 7,
        actions: [{ action: 'setExternalId', externalId: 'standin|sub-1' }],
      },
    ])
  })
})
