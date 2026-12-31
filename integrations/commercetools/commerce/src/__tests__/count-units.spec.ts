import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { ConfigService } from '@nestjs/config'
import { ServerClientService } from '@integrations/commercetools-core'
import { countUnits } from '../sales/count-units'
import { FAKE_ENV, fakeCommercetools } from './support/fake-commercetools'

const NOW = new Date('2026-06-30T12:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * DAY).toISOString()

interface Order {
  id: string
  createdAt: string
  orderState: string
  customerGroup?: { id: string }
  lineItems: { productId: string; quantity: number; lineItemMode: string }[]
}
const order = (
  id: string,
  sold: Record<string, number>,
  more: Partial<Order> = {}
): Order => ({
  id,
  createdAt: daysAgo(1),
  orderState: 'Open',
  lineItems: Object.entries(sold).map(([productId, quantity]) => ({
    productId,
    quantity,
    lineItemMode: 'Standard',
  })),
  ...more,
})

const variant = (count?: number) => ({
  attributes: count === undefined ? [] : [{ name: 'units-sold', value: count }],
})
/** A published product whose variants have these counts now */
const product = (id: string, ...counts: (number | undefined)[]) => ({
  id,
  key: `key-${id}`,
  version: 7,
  masterVariant: variant(counts[0]),
  variants: counts.slice(1).map(variant),
})

const COUNT = {
  name: 'units-sold',
  type: { name: 'number' },
  attributeConstraint: 'SameForAll',
  isSearchable: true,
}

/** What the project holds; `refuse` answers a status instead for a path */
interface Project {
  types: { id: string; key?: string; version: number; attributes: object[] }[]
  products: ReturnType<typeof product>[]
  orders: Order[]
  syntheticGroup?: string
  refuse?: Record<string, number>
}

const realFetch = globalThis.fetch
let project: Project
let writes: { path: string; body: { version: number; actions: object[] } }[]
let reads: URL[]
let lines: string[]

beforeEach(() => {
  project = {
    types: [{ id: 'type-1', version: 3, attributes: [COUNT] }],
    products: [product('a', undefined), product('b', undefined)],
    orders: [],
  }
  writes = []
  reads = []
  lines = []
  const fake = fakeCommercetools()
  // The package's fake signs in; what the count reads and writes is answered here
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.pathname.endsWith('/oauth/token')) {
      return fake.fetch(request)
    }
    const path = url.pathname.replace(/^\/[^/]+/, '')
    const status = project.refuse?.[path]
    if (status) {
      const message = `refused with ${status}`
      return Response.json({ statusCode: status, message }, { status })
    }
    if (request.method === 'POST') {
      writes.push({ path, body: (await request.json()) as never })
      return Response.json({})
    }
    reads.push(url)
    if (path === '/customer-groups/key=synthetic-checks') {
      return project.syntheticGroup
        ? Response.json({ id: project.syntheticGroup })
        : Response.json({ statusCode: 404, message: 'none' }, { status: 404 })
    }
    const found: Record<string, { id: string; createdAt?: string }[]> = {
      '/product-types': project.types,
      '/product-projections': project.products,
      '/orders': project.orders,
    }
    assert.ok(found[path], `no answer for ${request.method} ${path}`)
    assert.equal(url.searchParams.get('sort'), 'id asc')
    assert.equal(url.searchParams.get('offset'), null)
    const where = url.searchParams.getAll('where').join(' and ')
    const after = /\bid > "([^"]+)"/.exec(where)?.[1] ?? ''
    const since = /createdAt >= "([^"]+)"/.exec(where)?.[1] ?? ''
    return Response.json({
      results: found[path]
        .filter(({ id, createdAt = '' }) => id > after && createdAt >= since)
        .slice(0, Number(url.searchParams.get('limit'))),
    })
  }
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const run = () =>
  countUnits(
    new ServerClientService({
      getOrThrow: (key: string) => FAKE_ENV[key],
    } as ConfigService).getClient(),
    (line) => lines.push(line),
    NOW
  )

/** The counts written, by product: null where the attribute was removed */
const written = () =>
  Object.fromEntries(
    writes
      .filter(({ path }) => path.startsWith('/products/'))
      .map(({ path, body }) => [
        path.slice('/products/'.length),
        (body.actions[0] as { value?: number }).value ?? null,
      ])
  )

describe('countUnits', () => {
  it("adds up each product's units over the period's orders", async () => {
    project.orders = [
      order('o1', { a: 2, b: 1 }),
      order('o2', { a: 3 }),
      order('o3', { a: 50 }, { createdAt: daysAgo(31) }),
      order('o4', { b: 4 }, { createdAt: daysAgo(29) }),
    ]
    await run()
    assert.deepEqual(written(), { a: 5, b: 5 })
  })

  it('counts an order once when it is answered twice', async () => {
    project.orders = [order('o1', { a: 2 }), order('o1', { a: 2 })]
    await run()
    assert.deepEqual(written(), { a: 2 })
  })

  it('leaves out cancelled orders and those of the synthetic checks', async () => {
    project.syntheticGroup = 'group-synthetic'
    project.orders = [
      order('o1', { a: 1 }),
      order('o2', { a: 10 }, { orderState: 'Cancelled' }),
      order('o3', { a: 100 }, { customerGroup: { id: 'group-synthetic' } }),
      order('o4', { a: 1000 }, { customerGroup: { id: 'group-vip' } }),
    ]
    await run()
    assert.deepEqual(written(), { a: 1001 })
  })

  it('leaves out the gifts a discount adds, also of a product that was bought', async () => {
    const mixed = order('o1', { a: 2 })
    mixed.lineItems.push(
      { productId: 'a', quantity: 1, lineItemMode: 'GiftLineItem' },
      { productId: 'b', quantity: 1, lineItemMode: 'GiftLineItem' }
    )
    project.orders = [mixed]
    await run()
    assert.deepEqual(written(), { a: 2 })
  })

  it('reads every page by the last id, never by an offset', async () => {
    const id = (n: number) => String(n).padStart(4, '0')
    project.orders = Array.from({ length: 250 }, (_, n) =>
      order(id(n), { [`p${id(n)}`]: 1 })
    )
    project.products = project.orders.map(({ id }) => product(`p${id}`))
    await run()
    assert.equal(Object.keys(written()).length, 250)
  })

  it('writes the live and the staged data in one action that publishes nothing, at the version read', async () => {
    project.orders = [order('o1', { a: 2 })]
    await run()
    assert.deepEqual(writes, [
      {
        path: '/products/a',
        body: {
          version: 7,
          actions: [
            {
              action: 'setAttributeInAllVariants',
              name: 'units-sold',
              value: 2,
              staged: false,
            },
          ],
        },
      },
    ])
  })

  it('writes only the products whose count changed, and removes it from those no longer sold', async () => {
    project.products = [
      product('a', 2, 2),
      product('b', 9),
      product('c', 4),
      product('d', 3, undefined),
      product('e', undefined),
    ]
    project.orders = [order('o1', { a: 2, c: 5, d: 3 })]
    await run()
    assert.deepEqual(written(), { b: null, c: 5, d: 3 })
  })

  it('reads the product versions before the orders', async () => {
    project.orders = [order('o1', { a: 2 })]
    await run()
    const paths = reads.map(({ pathname }) => pathname.split('/').at(-1))
    assert.ok(
      paths.indexOf('product-projections') < paths.indexOf('orders'),
      paths.join()
    )
  })

  it('adds the attribute to the product types without it, searchable and the same for all variants', async () => {
    project.types.push({ id: 'type-2', version: 5, attributes: [] })
    project.orders = [order('o1', { a: 2 })]
    await run()
    const [first, ...others] = writes
    assert.equal(first?.path, '/product-types/type-2')
    assert.equal(first.body.version, 5)
    const [action] = first.body.actions as { attribute: object }[]
    assert.deepEqual(action, {
      action: 'addAttributeDefinition',
      attribute: { ...COUNT, label: { en: 'Units sold' }, isRequired: false },
    })
    assert.deepEqual(
      others.map(({ path }) => path),
      ['/products/a']
    )
  })

  it('stops before any write at a product type with another attribute of that name', async () => {
    project.types = [
      { id: 'type-1', version: 3, attributes: [] },
      {
        id: 'type-2',
        key: 'shoes',
        version: 3,
        attributes: [{ ...COUNT, attributeConstraint: 'None' }],
      },
    ]
    await assert.rejects(run(), /shoes/)
    assert.deepEqual(writes, [])
  })

  for (const path of [
    '/product-types',
    '/product-projections',
    '/customer-groups/key=synthetic-checks',
    '/orders',
  ]) {
    it(`writes nothing when ${path} cannot be read`, async () => {
      project.types.push({ id: 'type-2', version: 5, attributes: [] })
      project.orders = [order('o1', { a: 2 })]
      project.refuse = { [path]: 403 }
      await assert.rejects(run(), { statusCode: 403 })
      assert.deepEqual(writes, [])
    })
  }

  it('keeps the counts when it reads no order at all', async () => {
    project.products = [product('a', 12), product('b', undefined)]
    project.orders = [order('o1', { a: 2 }, { createdAt: daysAgo(40) })]
    await assert.rejects(run(), /No orders in the last 30 days, but 1 products/)
    assert.deepEqual(writes, [])
  })

  for (const status of [404, 409]) {
    it(`skips a product that answers ${status} and writes the others`, async () => {
      project.orders = [order('o1', { a: 2, b: 1 })]
      project.refuse = { '/products/a': status }
      await run()
      assert.deepEqual(written(), { b: 1 })
      assert.ok(lines.some((line) => line.includes('Skipped key-a')))
    })
  }

  it('writes the others and then fails, naming a product commercetools finds invalid', async () => {
    project.orders = [order('o1', { a: 2, b: 1 })]
    project.refuse = { '/products/a': 400 }
    await assert.rejects(run(), /key-a/)
    assert.deepEqual(written(), { b: 1 })
  })

  it('stops at any other failed write', async () => {
    project.orders = [order('o1', { a: 2, b: 1 })]
    project.refuse = { '/products/a': 403 }
    await assert.rejects(run(), { statusCode: 403 })
    assert.deepEqual(written(), {})
  })
})
