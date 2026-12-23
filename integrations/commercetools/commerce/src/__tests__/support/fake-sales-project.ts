// A commercetools project in memory for the sales counter: orders, customer groups and custom objects, queried with
// the predicates the counter writes; an unexpected call fails loudly
import type { Client } from '@integrations/commercetools-core'

const failure = (statusCode: number, code: string) =>
  Object.assign(new Error(code), { statusCode, body: { errors: [{ code }] } })

export const notFound = () => failure(404, 'ResourceNotFound')
/** What commercetools answers for a custom object it does not have */
const noSuchObject = () => failure(404, 'InvalidSubject')
export const concurrentModification = () =>
  failure(409, 'ConcurrentModification')

export interface FakeOrder {
  id: string
  createdAt: string
  completedAt?: string
  orderState?: string
  customerGroup?: { typeId: 'customer-group'; id: string }
  lineItems: { productId: string; quantity: number }[]
}

interface QueryArgs {
  where?: string | string[]
  sort?: string
  limit?: number
}

/** `field op literal`, or `value(field op literal)`: the only predicates the counter writes */
const PREDICATE = /^(?:value\((\w+) (>=|<|>) (.+)\)|(\w+) (>=|<|>) (.+))$/

function matches(record: Record<string, unknown>, where: QueryArgs['where']) {
  return [where ?? []].flat().every((predicate) => {
    const parsed = PREDICATE.exec(predicate)
    if (!parsed) {
      throw new Error(`The fake reads no predicate like ${predicate}`)
    }
    const [field, op, literal] = parsed[1]
      ? parsed.slice(1, 4)
      : parsed.slice(4, 7)
    const actual = record[field!] as string | number
    const expected = JSON.parse(literal!) as string | number
    return op === '>='
      ? actual >= expected
      : op === '<'
        ? actual < expected
        : actual > expected
  })
}

function query<T>(
  records: T[],
  view: (record: T) => Record<string, unknown>,
  { where, sort, limit = 20 }: QueryArgs
): T[] {
  const field = sort?.split(' ')[0]
  const of = (record: T) => String(field && view(record)[field])
  return records
    .filter((record) => matches(view(record), where))
    .sort((a, b) => (of(a) < of(b) ? -1 : of(a) > of(b) ? 1 : 0))
    .slice(0, limit)
}

/** The project, its stores of record, and how often the counter called each kind of request */
export function fakeSalesProject() {
  const orders = new Map<string, FakeOrder>()
  const groups = new Map<string, { id: string }>()
  const objects = new Map<
    string,
    Map<string, { key: string; value: unknown }>
  >()
  const calls = { orderReads: 0, writes: 0, deletes: 0 }
  /** Keys whose next write answers 409, as when another instance writes them at the same time */
  const conflictOnce = new Set<string>()
  /** An error every order read throws, as when commercetools fails */
  let orderReadFailure: (() => Error) | undefined

  const container = (name: string) => {
    if (!objects.has(name)) {
      objects.set(name, new Map())
    }
    return objects.get(name)!
  }

  const client = {
    orders: () => ({
      withId: ({ ID }: { ID: string }) => ({
        get: () => ({
          execute: async () => {
            calls.orderReads++
            if (orderReadFailure) {
              throw orderReadFailure()
            }
            const order = orders.get(ID)
            if (!order) {
              throw notFound()
            }
            return { body: order }
          },
        }),
      }),
      get: ({ queryArgs }: { queryArgs: QueryArgs }) => ({
        execute: async () => ({
          body: {
            results: query(
              [...orders.values()],
              ({ id, createdAt }) => ({ id, createdAt }),
              queryArgs
            ),
          },
        }),
      }),
    }),
    customerGroups: () => ({
      withKey: ({ key }: { key: string }) => ({
        get: () => ({
          execute: async () => {
            const group = groups.get(key)
            if (!group) {
              throw notFound()
            }
            return { body: group }
          },
        }),
      }),
    }),
    customObjects: () => ({
      post: ({
        body,
      }: {
        body: { container: string; key: string; value: unknown }
      }) => ({
        execute: async () => {
          if (conflictOnce.delete(body.key)) {
            throw concurrentModification()
          }
          calls.writes++
          container(body.container).set(body.key, {
            key: body.key,
            value: JSON.parse(JSON.stringify(body.value)),
          })
          return { body }
        },
      }),
      withContainerAndKey: ({
        container: name,
        key,
      }: Record<string, string>) => ({
        get: () => ({
          execute: async () => {
            const stored = container(name!).get(key!)
            if (!stored) {
              throw noSuchObject()
            }
            return { body: stored }
          },
        }),
        delete: () => ({
          execute: async () => {
            if (!container(name!).delete(key!)) {
              throw notFound()
            }
            calls.deletes++
            return { body: {} }
          },
        }),
      }),
      withContainer: ({ container: name }: { container: string }) => ({
        get: ({ queryArgs }: { queryArgs: QueryArgs }) => ({
          execute: async () => ({
            body: {
              results: query(
                [...container(name).values()],
                ({ key, value }) => ({ key, ...(value as object) }),
                queryArgs
              ),
            },
          }),
        }),
      }),
    }),
  }

  return {
    client: client as unknown as Client,
    orders,
    groups,
    objects: container,
    calls,
    conflictOnce,
    failOrderReads: (error?: () => Error) => (orderReadFailure = error),
  }
}
