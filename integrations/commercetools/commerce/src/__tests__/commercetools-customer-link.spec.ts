import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { CommercetoolsCustomerLinkService } from '../services/customer-link.service'

/** A guest's resources by kind, for adoptGuest: carts, payments, shopping lists; and the customer's own carts. */
type Owned = Partial<
  Record<
    'carts' | 'payments' | 'shoppingLists' | 'customerCarts',
    { id: string; version: number }[]
  >
>

/** A cart as the merge reads it: USD, in `store` or none, these lines. */
const cart = (
  id: string,
  version: number,
  lines: [string, string, number, string?][] = [],
  store?: string
) => ({
  id,
  version,
  totalPrice: { currencyCode: 'USD' },
  ...(store && { store: { typeId: 'store', key: store } }),
  lineItems: lines.map(([lineId, productId, quantity, mode]) => ({
    id: lineId,
    productId,
    variant: { id: 1 },
    quantity,
    lineItemMode: mode ?? 'Standard',
    // the store's channels, as its lines carry them
    distributionChannel: { typeId: 'channel', id: 'store-prices' },
    supplyChannel: { typeId: 'channel', id: 'store-stock' },
  })),
})

/** `refused`: the error an update or delete of each id rejects with, as commercetools refuses one. */
function fakeClient(
  results: { id: string; version?: number }[] = [],
  owned: Owned = {},
  refused: Record<string, unknown> = {}
) {
  const calls = {
    get: [] as unknown[],
    post: [] as unknown[],
    updates: [] as unknown[],
    deletes: [] as unknown[],
  }
  const execute = <T>(body: T) => ({ execute: async () => ({ body }) })
  // what a guest can own: queried and updated by kind
  const guestResource = (resource: keyof Owned) => ({
    get: (args: { queryArgs: { where: string[] } }) => {
      calls.get.push({ resource, ...args })
      // a query by customer id is for the customer's own cart
      const kind = args.queryArgs.where[0].startsWith('customerId=')
        ? 'customerCarts'
        : resource
      return execute({ results: owned[kind] ?? [] })
    },
    withId: ({ ID }: { ID: string }) => ({
      post: (args: { body: object }) => {
        if (ID in refused) {
          return { execute: () => Promise.reject(refused[ID]) }
        }
        calls.updates.push({ resource, ID, ...args.body })
        return execute({})
      },
      delete: (args: object) => {
        if (ID in refused) {
          return { execute: () => Promise.reject(refused[ID]) }
        }
        calls.deletes.push({ resource, ID, ...args })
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
  it("adopts the guest's active carts (the customer has none), payments and shopping lists, found by the quoted anonymous id, each at its own version", async () => {
    const { service, calls } = fakeClient([], {
      carts: [cart('cart-1', 3), cart('cart-2', 8)],
      payments: [{ id: 'payment-1', version: 2 }],
      shoppingLists: [{ id: 'list-1', version: 5 }],
    })

    await service.adoptGuest('guest" or customerId="x', 'ct-1')

    const guest = 'anonymousId="guest\\" or customerId=\\"x"'
    const customerCartQuery = {
      resource: 'carts',
      queryArgs: {
        where: [
          'customerId="ct-1"',
          'cartState="Active"',
          'totalPrice(currencyCode="USD")',
          'store is not defined',
        ],
        sort: 'lastModifiedAt desc',
        limit: 1,
      },
    }
    assert.deepEqual(calls.get, [
      {
        resource: 'carts',
        queryArgs: {
          where: [guest, 'cartState="Active"', 'customerId is not defined'],
        },
      },
      customerCartQuery,
      customerCartQuery,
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

  it("merges a guest cart into the customer's active cart, a shared line at its higher quantity, a new one with its channels, gifts left out, then deletes it", async () => {
    const { service, calls } = fakeClient([], {
      carts: [
        cart('guest-cart', 4, [
          ['g-1', 'shirt', 3],
          ['g-2', 'cap', 1],
          ['g-3', 'socks', 1, 'GiftLineItem'],
        ]),
      ],
      customerCarts: [cart('customer-cart', 9, [['c-1', 'shirt', 1]])],
    })

    await service.adoptGuest('guest', 'ct-1')

    assert.deepEqual(calls.updates, [
      {
        resource: 'carts',
        ID: 'customer-cart',
        version: 9,
        actions: [
          { action: 'changeLineItemQuantity', lineItemId: 'c-1', quantity: 3 },
          {
            action: 'addLineItem',
            productId: 'cap',
            variantId: 1,
            quantity: 1,
            distributionChannel: { typeId: 'channel', id: 'store-prices' },
            supplyChannel: { typeId: 'channel', id: 'store-stock' },
          },
        ],
      },
    ])
    assert.deepEqual(calls.deletes, [
      { resource: 'carts', ID: 'guest-cart', queryArgs: { version: 4 } },
    ])
  })

  it('moves a guest cart commercetools refuses to merge to the customer as it is, and keeps it: the sign-in goes on', async () => {
    const { service, calls } = fakeClient(
      [],
      {
        carts: [cart('guest-cart', 4, [['g-1', 'unpublished', 1]])],
        customerCarts: [cart('customer-cart', 9, [['c-1', 'shirt', 1]])],
      },
      {
        'customer-cart': {
          statusCode: 400,
          body: { errors: [{ code: 'MatchingPriceNotFound' }] },
        },
      }
    )

    await service.adoptGuest('guest', 'ct-1')

    assert.deepEqual(calls.updates, [
      {
        resource: 'carts',
        ID: 'guest-cart',
        version: 4,
        actions: [{ action: 'setCustomerId', customerId: 'ct-1' }],
      },
    ])
    assert.deepEqual(calls.deletes, [])
  })

  it('goes on when a merged guest cart cannot be deleted: logs it, and still hands payments and shopping lists over', async () => {
    const { service, calls } = fakeClient(
      [],
      {
        carts: [cart('guest-cart', 4, [['g-1', 'cap', 1]])],
        customerCarts: [cart('customer-cart', 9, [['c-1', 'shirt', 1]])],
        payments: [{ id: 'payment-1', version: 2 }],
        shoppingLists: [{ id: 'list-1', version: 5 }],
      },
      { 'guest-cart': { statusCode: 409 } }
    )
    const warn = mock.method(
      (service as unknown as { logger: { warn: () => void } }).logger,
      'warn',
      () => {}
    )

    await service.adoptGuest('guest', 'ct-1')

    assert.equal(warn.mock.callCount(), 1)
    assert.deepEqual(
      (calls.updates as { resource: string; ID: string }[]).map(
        ({ resource, ID }) => [resource, ID]
      ),
      [
        ['carts', 'customer-cart'],
        ['payments', 'payment-1'],
        ['shoppingLists', 'list-1'],
      ]
    )
  })

  it("logs a refused merge and a refused delete with the error as `err`, never the platform's message in the log text", async () => {
    const refusal = Object.assign(
      new Error('Refused for shopper@example.com'),
      { statusCode: 400, body: { errors: [{ code: 'MatchingPriceNotFound' }] } }
    )
    for (const refusedId of ['customer-cart', 'guest-cart']) {
      const { service } = fakeClient(
        [],
        {
          carts: [cart('guest-cart', 4, [['g-1', 'cap', 1]])],
          customerCarts: [cart('customer-cart', 9, [['c-1', 'shirt', 1]])],
        },
        { [refusedId]: refusal }
      )
      const warn = mock.method(
        (service as unknown as { logger: { warn: () => void } }).logger,
        'warn',
        () => {}
      )

      await service.adoptGuest('guest', 'ct-1')

      assert.equal(warn.mock.callCount(), 1, refusedId)
      const [fields, text] = warn.mock.calls[0].arguments as unknown as [
        { err?: unknown },
        string,
      ]
      assert.equal(fields.err, refusal, refusedId)
      assert.doesNotMatch(text, /Refused|shopper@|MatchingPriceNotFound/)
    }
  })

  it("looks for the customer's cart in the guest cart's store", async () => {
    const { service, calls } = fakeClient([], {
      carts: [cart('guest-cart', 4, [['g-1', 'shirt', 1]], 'b2c-retail-store')],
    })

    await service.adoptGuest('guest', 'ct-1')

    assert.partialDeepStrictEqual(calls.get, [
      {},
      {
        resource: 'carts',
        queryArgs: {
          where: [
            'customerId="ct-1"',
            'cartState="Active"',
            'totalPrice(currencyCode="USD")',
            'store(key="b2c-retail-store")',
          ],
        },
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
