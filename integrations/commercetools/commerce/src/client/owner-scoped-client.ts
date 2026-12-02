import type { CommerceOwner } from '@core/contracts/core/request-providers'
import type { Client } from '@integrations/commercetools-core'

/**
 * `me()` for a customer or guest that commercetools did not sign in (an outside identity provider): the same calls
 * on the project API, with SHOPin checking ownership, since a project token is not bound to anyone. The owner comes
 * from the BFF session only. Store scoping is the same as `me()` here: none.
 *
 * - by id (read, update, delete): fetched, and 404 unless the owner is the session's; an update is checked before
 *   it is sent
 * - list: the session's owner is part of the predicate
 * - create: the session's owner is written into the draft, whatever the body says
 * - no update may change the owner (`setCustomerId`, `setAnonymousId`, `setCustomer`)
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

const OWNER_ACTIONS = new Set([
  'setCustomerId',
  'setAnonymousId',
  'setCustomer',
])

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

function refuseOwnerChange(args: Args) {
  if (args?.body?.actions?.some(({ action }) => OWNER_ACTIONS.has(action))) {
    throw error(400, 'The owner of a resource cannot be changed')
  }
}

function owned(api: Api, owner: CommerceOwner, field: OwnerField) {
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
      : `anonymousId=${quoted(owner.anonymousId)}`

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
          refuseOwnerChange(args)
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
  const carts = owned(server.carts() as unknown as Api, owner, 'customerId')
  const orders = owned(server.orders() as unknown as Api, owner, 'customerId')
  const customer = () => {
    if (!('customerId' in owner)) {
      throw error(401, 'No customer session')
    }
    return server.customers().withId({ ID: owner.customerId })
  }

  const me = () => ({
    get: () => customer().get(),
    post: (args: Args) => {
      refuseOwnerChange(args)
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
      post: ({ body }: { body: { id: string; version: number } }) =>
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
              })
              .execute()
          },
        }) as Request,
    }),
    shoppingLists: () =>
      owned(server.shoppingLists() as unknown as Api, owner, 'customer'),
    payments: () =>
      owned(server.payments() as unknown as Api, owner, 'customer'),
  })

  // Only what commerce reaches through the user client: me(), and the shipping methods of the owner's own cart.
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
  })

  return { me, shippingMethods } as unknown as Client
}
