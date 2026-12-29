import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { Logger } from '@nestjs/common'
import type { ProductSearchFacetExpression } from '@commercetools/platform-sdk'
import { outcomes } from '@core/contracts/testing/mock-calls'
import { executeFacetedSearch } from '../helpers/faceted-search'
import { buildFacets } from '../helpers/product-collection-filters'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { fakeStores } from './fake-stores'

// The commercetools limits the guards keep: docs.commercetools.com/api/limits and /api/search-query-language.
// MAX_FACETS is our own cap; commercetools documents none.
const SEARCH_WINDOW = 10_000
const SEARCH_MAX_LIMIT = 100
const TERMS_PER_FACET = 200
const MAX_FACETS = 50
const QUERY_MAX_LIMIT = 500
const PRICES = { priceCurrency: 'USD', priceCountry: 'US' }

/** Runs a faceted search on a client that finds nothing; the Product Search bodies it was sent. */
async function searchBodies(
  page: { limit: number; offset: number },
  facets: ProductSearchFacetExpression[] = []
) {
  const execute = async () => ({ body: { results: [], total: 0 } })
  const post = mock.fn<(request: { body: Record<string, unknown> }) => unknown>(
    () => ({ execute })
  )
  await executeFacetedSearch({
    client: { products: () => ({ search: () => ({ post }) }) } as never,
    baseQuery: {} as never,
    countQuery: {} as never,
    hasActiveFilters: true,
    postFilters: [],
    facets,
    sortExpressions: [],
    language: 'en-US',
    prices: PRICES,
    storeKey: 'us-store',
    ...page,
    searchWindow: true,
    filterableAttributes: [],
  })
  return post.mock.calls.map((call) => call.arguments[0].body)
}

describe('commercetools search window', () => {
  for (const [name, asked, sent] of [
    ['a page inside the window', [24, 48], [24, 48]],
    ['the last partial page (page 417 of 24)', [24, 9984], [16, 9984]],
    ['a page past the window (page 500 of 24)', [24, 11_976], [16, 9984]],
    ['page 101 of 100', [100, 10_000], [100, 9900]],
    ['a limit over the search maximum', [500, 0], [100, 0]],
  ] as const) {
    it(`sends ${name} as limit ${sent[0]}, offset ${sent[1]}`, async () => {
      const [main] = await searchBodies({ limit: asked[0], offset: asked[1] })

      assert.deepEqual([main.limit, main.offset], sent)
      assert.ok((main.limit as number) <= SEARCH_MAX_LIMIT)
      assert.ok(
        (main.offset as number) + (main.limit as number) <= SEARCH_WINDOW
      )
    })
  }
})

describe('commercetools search window, by caller', () => {
  /** A client that finds nothing in a category `c-1`; the offsets of the Product Search requests sent */
  function catalogClient() {
    const post = mock.fn<(request: { body: { offset: number } }) => unknown>(
      () => ({
        execute: async () => ({ body: { results: [], total: 0, facets: [] } }),
      })
    )
    const categories = [{ id: 'c-1', slug: { 'en-US': 'shirts' } }]
    const client = {
      products: () => ({ search: () => ({ post }) }),
      categories: () => ({
        get: () => ({
          execute: async () => ({ body: { results: categories } }),
        }),
      }),
    }
    const offsets = () => post.mock.calls.map((c) => c.arguments[0].body.offset)
    const deps = [
      client,
      { getCurrentLanguage: () => 'en-US' },
      { getFilterableAttributes: async () => [] },
      fakeStores(),
    ] as const
    return { offsets, deps }
  }

  it('clamps a search results page past the window, and says how many results can be paged', async () => {
    const { offsets, deps } = catalogClient()
    const service = new ProductSearchService(
      ...(deps as never as [never, never, never, never])
    )

    const result = await service.searchProducts({
      query: 'shirt',
      faceted: true,
      limit: 24,
      page: 501,
    } as never)

    assert.deepEqual(offsets(), [9984])
    assert.equal(result.maxPageableResults, SEARCH_WINDOW)
  })

  it('sends a category page past the window as asked', async () => {
    const { offsets, deps } = catalogClient()
    const service = new ProductCollectionService(
      ...(deps as never as [never, never, never, never])
    )

    await service.getProductCollection('shirts', 501, 24)

    assert.deepEqual(offsets(), [12_000])
  })
})

describe('commercetools facet values', () => {
  it('asks at most the documented number of values per facet, in both requests', async () => {
    const bodies = await searchBodies({ limit: 24, offset: 0 }, [
      { distinct: { name: 'a', field: 'a', limit: 500 } },
      { distinct: { name: 'b', field: 'b' } },
    ])

    assert.equal(bodies.length, 2)
    for (const body of bodies) {
      const facets = body.facets as { distinct: { limit: number } }[]
      assert.deepEqual(
        facets.map((f) => f.distinct.limit),
        [TERMS_PER_FACET, TERMS_PER_FACET]
      )
    }
  })
})

/** The attributes service over a product type query that answers, in turn, each of `pages`. */
function productTypesAnswering(...pages: (object[] | Error)[]) {
  const execute = outcomes(
    ...pages.map((p) =>
      p instanceof Error ? { reject: p } : { resolve: { body: { results: p } } }
    )
  )
  const get = mock.fn<
    (request: { queryArgs: Record<string, unknown> }) => unknown
  >(() => ({ execute }))
  const client = { productTypes: () => ({ get }) }
  return {
    asked: () => get.mock.calls.map((call) => call.arguments[0].queryArgs),
    service: new FilterableAttributesCacheService(client as never),
  }
}

/** `count` product types from id `from`, each with one searchable attribute of its own, or none */
const types = (from: number, count: number, searchable = true) =>
  Array.from({ length: count }, (_, i) => ({
    id: `type-${from + i}`,
    attributes: [
      {
        name: `attr-${from + i}`,
        label: {},
        isSearchable: searchable,
        type: { name: 'text' },
      },
    ],
  }))

describe('commercetools product types', () => {
  afterEach(() => mock.restoreAll())

  it('reads every page of product types, past the first 500', async () => {
    const { asked, service } = productTypesAnswering(
      types(0, QUERY_MAX_LIMIT, false),
      types(QUERY_MAX_LIMIT, 3)
    )

    const names = (await service.getFilterableAttributes()).map((a) => a.name)

    assert.deepEqual(names, ['attr-500', 'attr-501', 'attr-502'])
    assert.deepEqual(
      asked().map((a) => a.offset),
      [0, QUERY_MAX_LIMIT]
    )
    for (const args of asked()) {
      assert.ok((args.limit as number) <= QUERY_MAX_LIMIT)
      assert.deepEqual(args.sort, ['id asc'])
    }
  })

  it('reads the product types once per process', async () => {
    const { asked, service } = productTypesAnswering(types(0, 3))

    await service.getFilterableAttributes()
    await service.getFilterableAttributes()

    assert.equal(asked().length, 1)
  })

  it('keeps nothing when a later page fails, and reads all pages again next time', async () => {
    const down = new Error('down')
    const { asked, service } = productTypesAnswering(
      types(0, QUERY_MAX_LIMIT),
      down,
      types(0, 3)
    )

    await assert.rejects(service.getFilterableAttributes(), (e) => e === down)
    assert.equal((await service.getFilterableAttributes()).length, 3)
    assert.deepEqual(
      asked().map((a) => a.offset),
      [0, QUERY_MAX_LIMIT, 0]
    )
  })

  it('reads the product types once for calls at the same time, and warns once', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const { asked, service } = productTypesAnswering(types(0, 80))

    await Promise.all([
      service.getFilterableAttributes(),
      service.getFilterableAttributes(),
    ])

    assert.equal(asked().length, 1)
    assert.equal(warn.mock.callCount(), 1)
  })

  it('asks for at most our own cap of 50 facets, the price facet included', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const { service } = productTypesAnswering(types(0, 80))

    const attributes = await service.getFilterableAttributes()

    assert.equal(buildFacets('en-US', attributes, PRICES).length, MAX_FACETS)
    assert.equal(attributes.at(-1)?.name, 'attr-48')
    assert.equal(warn.mock.callCount(), 1)
    assert.match(String(warn.mock.calls[0].arguments[0]), /attr-49\b.*attr-79/)
  })

  it('keeps the attributes of the first product types by key, and cuts a type without a key first', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    // In id order: attr-0 without a key, attr-1 with the last key, attr-49 with the first
    const { service } = productTypesAnswering(
      types(0, 50).map((type, i) =>
        i === 0
          ? type
          : { ...type, key: `key-${String(50 - i).padStart(2, '0')}` }
      )
    )

    const names = (await service.getFilterableAttributes()).map((a) => a.name)

    assert.deepEqual(
      names,
      Array.from({ length: 49 }, (_, i) => `attr-${49 - i}`)
    )
  })
})

/** `count` attributes of one level; without a level commercetools means the variant's */
const attributes = (count: number, level?: string, isSearchable = true) =>
  Array.from({ length: count }, (_, i) => ({
    name: `${level}-${isSearchable}-${i}`,
    label: {},
    level,
    isSearchable,
    type: { name: 'number' },
  }))

describe('commercetools Product Search indexing limit', () => {
  afterEach(() => mock.restoreAll())

  for (const [name, attrs, warned] of [
    ['50 on the product level', attributes(50, 'Product'), []],
    ['51 on the product level', attributes(51, 'Product'), ['51 product']],
    ['50 on the variant level', attributes(50, 'Variant'), []],
    ['51 on the variant level', attributes(51, 'Variant'), ['51 variant']],
    ['51 without a level', attributes(51), ['51 variant']],
    [
      '50 on each level',
      [...attributes(50, 'Product'), ...attributes(50, 'Variant')],
      [],
    ],
    [
      '51 and 52, one level each',
      [...attributes(51, 'Product'), ...attributes(52, 'Variant')],
      ['51 product', '52 variant'],
    ],
    [
      '50 searchable and 51 not',
      [...attributes(50, 'Product'), ...attributes(51, 'Product', false)],
      [],
    ],
  ] as const) {
    it(`${name}: warns about ${warned.join(' and ') || 'nothing'}`, async () => {
      const warn = mock.method(Logger.prototype, 'warn', () => {})
      const { service } = productTypesAnswering([
        { id: 'type-0', key: 'shoes', attributes: attrs },
      ])

      await service.getFilterableAttributes()

      const lines = warn.mock.calls.map((call) => String(call.arguments[0]))
      assert.equal(lines.length, warned.length)
      warned.forEach((count, i) =>
        assert.match(lines[i], new RegExp(`"shoes".* ${count}-level`))
      )
    })
  }

  it('reads at start and shares that read; a failed one is logged, read again and warned about once', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const over = [{ id: 'type-0', attributes: attributes(51) }]
    const { asked, service } = productTypesAnswering(new Error('down'), over)

    assert.equal(service.onModuleInit(), undefined)
    assert.equal(asked().length, 1)
    await assert.rejects(service.getFilterableAttributes(), /down/)
    await setImmediate()
    assert.equal(asked().length, 1)
    assert.equal(warn.mock.callCount(), 1)

    await service.getFilterableAttributes()
    await service.getFilterableAttributes()
    assert.equal(asked().length, 2)
    assert.equal(warn.mock.callCount(), 2)
    assert.match(String(warn.mock.calls[1].arguments[0]), /"type-0"/)
  })
})
