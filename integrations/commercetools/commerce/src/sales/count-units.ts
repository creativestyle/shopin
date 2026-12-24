import type {
  AttributeDefinition,
  AttributeDefinitionDraft,
  Order,
} from '@commercetools/platform-sdk'
import type { Client } from '@integrations/commercetools-core'
import { hasStatusCode } from '../helpers/has-status-code'
import { isNotFoundError } from '../helpers/is-not-found-error'

/** The variant attribute with the product's units sold, the same on every variant: Product Search sorts by it */
export const UNITS_SOLD = 'units-sold'
/** The recent period the units are counted over, up to the run */
const PERIOD_DAYS = 30
/** Orders and products come whole: 500 a page may take longer than the client waits for an answer */
const PAGE_SIZE = 100
/** Test accounts order in this customer group (README, "Synthetic orders") */
const SYNTHETIC_GROUP_KEY = 'synthetic-checks'

// SameForAll: the product page must not offer it as an option to choose
const UNITS_SOLD_DEFINITION = {
  name: UNITS_SOLD,
  label: { en: 'Units sold' },
  type: { name: 'number' },
  isRequired: false,
  isSearchable: true,
  attributeConstraint: 'SameForAll',
} satisfies AttributeDefinitionDraft

/** Whether a product type's attribute is the one the command adds, so the shop can sort by it */
export const isUnitsSold = (attribute: AttributeDefinition): boolean =>
  attribute.name === UNITS_SOLD &&
  attribute.type.name === UNITS_SOLD_DEFINITION.type.name &&
  attribute.attributeConstraint === UNITS_SOLD_DEFINITION.attributeConstraint &&
  attribute.isSearchable

type PageQuery = {
  limit: number
  sort: string[]
  withTotal: false
  where: string[]
}

/** Every resource, paged by the last id: commercetools refuses an offset above 10,000 */
async function* byId<T extends { id: string }>(
  read: (queryArgs: PageQuery) => {
    execute(): Promise<{ body: { results: T[] } }>
  },
  where: string[] = []
): AsyncGenerator<T> {
  let after: string[] = []
  for (;;) {
    const { body } = await read({
      limit: PAGE_SIZE,
      sort: ['id asc'],
      withTotal: false,
      where: [...where, ...after],
    }).execute()
    yield* body.results
    if (body.results.length < PAGE_SIZE) {
      return
    }
    after = [`id > "${body.results.at(-1)!.id}"`]
  }
}

/** The product types without the attribute; one that has another attribute by its name stops the run */
async function typesToExtend(client: Client) {
  const types: { id: string; version: number }[] = []
  for await (const type of byId((queryArgs) =>
    client.productTypes().get({ queryArgs })
  )) {
    const existing = type.attributes?.find(({ name }) => name === UNITS_SOLD)
    if (!existing) {
      types.push({ id: type.id, version: type.version })
    } else if (!isUnitsSold(existing)) {
      throw new Error(
        `Product type ${type.key ?? type.name} has its own attribute "${UNITS_SOLD}": it has to be a searchable number with the constraint SameForAll. Nothing was written.`
      )
    }
  }
  return types
}

/** Every published product, with the count each of its variants has now */
async function publishedProducts(client: Client) {
  const products = []
  for await (const product of byId((queryArgs) =>
    client.productProjections().get({ queryArgs })
  )) {
    products.push({
      id: product.id,
      name: product.key ?? product.id,
      version: product.version,
      counts: [product.masterVariant, ...product.variants].map(
        ({ attributes }) =>
          attributes?.find(({ name }) => name === UNITS_SOLD)?.value as
            | number
            | undefined
      ),
    })
  }
  return products
}

/** The id of the test accounts' group; a project without the group has no synthetic orders to leave out */
async function syntheticGroupId(client: Client): Promise<string | undefined> {
  try {
    const group = client.customerGroups().withKey({ key: SYNTHETIC_GROUP_KEY })
    return (await group.get().execute()).body.id
  } catch (error) {
    if (isNotFoundError(error)) {
      return undefined
    }
    throw error
  }
}

/** Units sold per product id, each order once by its id; without gifts, cancelled orders and the synthetic group's */
async function unitsPerProduct(
  orders: AsyncIterable<Order>,
  syntheticGroup: string | undefined
) {
  const read = new Set<string>()
  const units = new Map<string, number>()
  for await (const order of orders) {
    if (read.has(order.id)) {
      continue
    }
    read.add(order.id)
    if (
      order.orderState === 'Cancelled' ||
      (syntheticGroup && order.customerGroup?.id === syntheticGroup)
    ) {
      continue
    }
    for (const { productId, quantity, lineItemMode } of order.lineItems) {
      if (lineItemMode === 'GiftLineItem') {
        continue
      }
      units.set(productId, (units.get(productId) ?? 0) + quantity)
    }
  }
  return { units, orders: read.size }
}

/**
 * Writes each published product's units sold in the period, counted from the orders themselves, so a run repeats or
 * completes the one before. Everything is read before the first write: a failed read changes nothing.
 */
export async function countUnits(
  client: Client,
  log: (line: string) => void,
  now = new Date()
): Promise<void> {
  const types = await typesToExtend(client)
  // Before the orders: a product changed after this read refuses the write, so no older count goes over a newer one
  const products = await publishedProducts(client)
  const since = new Date(now.getTime() - PERIOD_DAYS * 24 * 60 * 60 * 1000)
  const { units, orders } = await unitsPerProduct(
    byId(
      (queryArgs) => client.orders().get({ queryArgs }),
      [`createdAt >= "${since.toISOString()}"`]
    ),
    await syntheticGroupId(client)
  )
  log(`Read ${orders} orders of the last ${PERIOD_DAYS} days.`)
  const counted = products.filter(({ counts }) =>
    counts.some((count) => count !== undefined)
  )
  if (!orders && counted.length) {
    throw new Error(
      `No orders in the last ${PERIOD_DAYS} days, but ${counted.length} products have a count. Nothing was written: check that the project is the shop's own.`
    )
  }

  for (const { id, version } of types) {
    const actions = [
      {
        action: 'addAttributeDefinition' as const,
        attribute: UNITS_SOLD_DEFINITION,
      },
    ]
    await client
      .productTypes()
      .withId({ ID: id })
      .post({ body: { version, actions } })
      .execute()
  }
  log(`Added "${UNITS_SOLD}" to ${types.length} product types.`)

  let written = 0
  const refused: string[] = []
  for (const { id, name, version, counts } of products) {
    const value = units.get(id)
    if (counts.every((count) => count === value)) {
      continue
    }
    try {
      await client
        .products()
        .withId({ ID: id })
        .post({
          body: {
            version,
            // Current and staged data alike; without a value the attribute is removed. It publishes nothing
            actions: [
              {
                action: 'setAttributeInAllVariants',
                name: UNITS_SOLD,
                value,
                staged: false,
              },
            ],
          },
        })
        .execute()
      written++
    } catch (error) {
      const status = hasStatusCode(error) && error.statusCode
      if (status === 400) {
        refused.push(name)
      } else if (status === 404 || status === 409) {
        log(`Skipped ${name}: changed or deleted during the run.`)
      } else {
        throw error
      }
    }
  }
  log(`Wrote the count of ${written} products.`)
  if (refused.length) {
    throw new Error(
      `commercetools refused the count of ${refused.length} products, whose data it finds invalid: ${refused.join(', ')}`
    )
  }
}
