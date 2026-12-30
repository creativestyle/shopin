import type { CommerceOwner } from '@core/contracts/core/request-providers'
import type { Client } from '@integrations/commercetools-core'

/**
 * `me()` for a customer or guest that commercetools did not sign in (an outside identity provider): the same calls
 * on the project API, with SHOPin checking ownership, since a project token is not bound to anyone. The owner comes
 * from the BFF session only. A Store's `me().carts()` is the same over the Store's carts, so commercetools answers 404
 * for a cart of another Store.
 *
 * - by id (read, update, delete): fetched, and 404 unless the owner is the session's; an update is checked before
 *   it is sent
 * - list: the session's owner is part of the predicate
 * - create: the session's owner is written into the draft, whatever the body says
 * - an update may send only the actions commerce's services send (below): the project API takes more than `me()`
 *   does, such as a cart's `setCustomerGroup` or a customer's `setExternalId`, and anything that changes the owner
 */

type Body = Record<string, unknown> & { actions?: { action: string }[] }
type Args = { body?: Body; queryArgs?: Record<string, unknown> } | undefined
type Request = { execute(): Promise<{ body: unknown }> }
type Api = {
  withId(id: { ID: string }): {
    get(args?: Args): Request
    post(args: Args): Request
    delete(args?: Args): Request
  }
  get(args?: Args): Request
  post(args: Args): Request
}

/** The update actions commerce's services send through `me()`, per resource; anything else answers 400. */
const ACTIONS = {
  carts: new Set([
    'addLineItem',
    'changeLineItemQuantity',
    'removeLineItem',
    'addDiscountCode',
    'removeDiscountCode',
    'setShippingAddress',
    'setBillingAddress',
    'setShippingMethod',
    'addPayment',
    'removePayment',
    'setCustomType',
    'setCustomField',
    // `Multiple` carts: the addresses lines go to, and how many go where
    'addItemShippingAddress',
    'removeItemShippingAddress',
    'setLineItemShippingDetails',
  ]),
  orders: new Set<string>(),
  shoppingLists: new Set(['addLineItem', 'removeLineItem']),
  payments: new Set(['changeAmountPlanned']),
  customer: new Set([
    'addAddress',
    'changeAddress',
    'removeAddress',
    'addShippingAddressId',
    'addBillingAddressId',
    'setDefaultShippingAddress',
    'setDefaultBillingAddress',
    'changeEmail',
  ]),
}

const error = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode })

const notFound = () => error(404, 'Not found')

const quoted = (value: string) => JSON.stringify(value)

/** Carts and orders name their customer by id; shopping lists and payments by reference. */
type OwnerField = 'customerId' | 'customer'

function ownedBy(body: unknown, owner: CommerceOwner): boolean {
  const resource = body as {
    customerId?: string
    customer?: { id?: string }
    anonymousId?: string
  }
  const customerId = resource.customerId ?? resource.customer?.id
  return 'customerId' in owner
    ? customerId === owner.customerId
    : // a guest's resource only while no customer has it: an adopted cart (and its order) is the customer's alone
      !customerId && resource.anonymousId === owner.anonymousId
}

function allowOnly(allowed: Set<string>, args: Args) {
  const refused = args?.body?.actions?.find(
    ({ action }) => !allowed.has(action)
  )
  if (refused) {
    throw error(400, `Update action ${refused.action} is not allowed`)
  }
}

function owned(
  api: Api,
  owner: CommerceOwner,
  field: OwnerField,
  allowed: Set<string>
) {
  const draftOwner =
    'customerId' in owner
      ? field === 'customerId'
        ? { customerId: owner.customerId }
        : { customer: { typeId: 'customer', id: owner.customerId } }
      : { anonymousId: owner.anonymousId }
  const ownerWhere =
    'customerId' in owner
      ? field === 'customerId'
        ? `customerId=${quoted(owner.customerId)}`
        : `customer(id=${quoted(owner.customerId)})`
      : // a guest's only while no customer has it, as in ownedBy
        `anonymousId=${quoted(owner.anonymousId)} and ${field} is not defined`

  const check = async (ID: string, args?: Args) => {
    const response = await api.withId({ ID }).get(args).execute()
    if (!ownedBy(response.body, owner)) {
      throw notFound()
    }
    return response
  }
  const request = (run: () => Promise<{ body: unknown }>): Request => ({
    execute: run,
  })

  return {
    withId: ({ ID }: { ID: string }) => ({
      get: (args?: Args) => request(() => check(ID, args)),
      post: (args: Args) =>
        request(async () => {
          allowOnly(allowed, args)
          await check(ID)
          return api.withId({ ID }).post(args).execute()
        }),
      delete: (args?: Args) =>
        request(async () => {
          await check(ID)
          return api.withId({ ID }).delete(args).execute()
        }),
    }),
    get: (args: Args = {}) =>
      request(() => {
        const where = args.queryArgs?.where
        return api
          .get({
            ...args,
            queryArgs: {
              ...args.queryArgs,
              where: [
                ownerWhere,
                ...(where === undefined ? [] : [where].flat()),
              ],
            },
          })
          .execute()
      }),
    post: (args: Args) =>
      request(() => {
        // the body's owner fields never count: the session's owner is written instead
        const draft = { ...args?.body }
        delete draft.customerId
        delete draft.customer
        delete draft.anonymousId
        return api
          .post({ ...args, body: { ...draft, ...draftOwner } })
          .execute()
      }),
  }
}

/** The project API client with `me()` acting for the session's owner. */
export function ownerScopedClient(
  server: Client,
  owner: CommerceOwner
): Client {
  const ownedCarts = (api: unknown) =>
    owned(api as Api, owner, 'customerId', ACTIONS.carts)
  const carts = ownedCarts(server.carts())
  const orders = owned(
    server.orders() as unknown as Api,
    owner,
    'customerId',
    ACTIONS.orders
  )
  const customer = () => {
    if (!('customerId' in owner)) {
      throw error(401, 'No customer session')
    }
    return server.customers().withId({ ID: owner.customerId })
  }

  const me = () => ({
    get: () => customer().get(),
    post: (args: Args) => {
      allowOnly(ACTIONS.customer, args)
      return customer().post(args as never)
    },
    password: () => ({
      post: ({ body }: { body: Body }) => {
        if (!('customerId' in owner)) {
          throw error(401, 'No customer session')
        }
        return server
          .customers()
          .password()
          .post({ body: { ...body, id: owner.customerId } as never })
      },
    }),
    carts: () => carts,
    orders: () => ({
      ...orders,
      // An order is created from the session owner's own cart only
      post: ({
        body,
        queryArgs,
      }: {
        body: { id: string; version: number }
        queryArgs?: { expand?: string[] }
      }) =>
        ({
          execute: async () => {
            await carts.withId({ ID: body.id }).get().execute()
            return server
              .orders()
              .post({
                body: {
                  cart: { typeId: 'cart', id: body.id },
                  version: body.version,
                },
                queryArgs,
              })
              .execute()
          },
        }) as Request,
    }),
    shoppingLists: () =>
      owned(
        server.shoppingLists() as unknown as Api,
        owner,
        'customer',
        ACTIONS.shoppingLists
      ),
    payments: () =>
      owned(
        server.payments() as unknown as Api,
        owner,
        'customer',
        ACTIONS.payments
      ),
  })

  // Only what commerce reaches through the user client: me(), a Store's me().carts() and the shipping methods of the
  // owner's own cart.
  // No project endpoint is inherited, so anything else fails instead of acting for nobody in particular.
  const shippingMethods = () => ({
    matchingCart: () => ({
      get: (args: { queryArgs: { cartId: string } }) =>
        ({
          execute: async () => {
            await carts.withId({ ID: args.queryArgs.cartId }).get().execute()
            return server.shippingMethods().matchingCart().get(args).execute()
          },
        }) as Request,
    }),
    // A `Multiple` cart's methods for one of its addresses
    matchingCartLocation: () => ({
      get: (args: { queryArgs: { cartId: string; country: string } }) =>
        ({
          execute: async () => {
            await carts.withId({ ID: args.queryArgs.cartId }).get().execute()
            return server
              .shippingMethods()
              .matchingCartLocation()
              .get(args)
              .execute()
          },
        }) as Request,
    }),
  })

  const inStoreKeyWithStoreKeyValue = (store: { storeKey: string }) => ({
    me: () => ({
      carts: () =>
        ownedCarts(server.inStoreKeyWithStoreKeyValue(store).carts()),
    }),
  })

  return {
    me,
    shippingMethods,
    inStoreKeyWithStoreKeyValue,
  } as unknown as Client
}
