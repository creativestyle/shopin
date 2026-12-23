import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { _SearchQuery } from '@commercetools/platform-sdk'
import { OPTIONAL_SORT_OPTIONS, SORT_OPTIONS } from '@config/constants'
import { bestSellingPage, type IdSearch } from '../helpers/best-selling-page'
import { executeFacetedSearch } from '../helpers/faceted-search'
import { buildSortExpressions } from '../helpers/product-collection-filters'
import { ProductCollectionService } from '../services/product-collection.service'
import type { BestSeller } from '../sales/sales-counter'
import { fakeStores } from './fake-stores'

const BASE: _SearchQuery = {
  exact: { field: 'categoriesSubTree', value: 'c-1' },
}

type IdCriterion = { exact: { values: string[] } } | { or: IdCriterion[] }
const idsIn = (criterion: IdCriterion): string[] =>
  'or' in criterion ? criterion.or.flatMap(idsIn) : criterion.exact.values

/** The listing's products (id, days since created) as bestSellingPage's searches find them, and what they asked */
function listing(...products: [string, number][]) {
  const sorted = [...products]
    .sort(([a, x], [b, y]) => x - y || (a < b ? -1 : 1))
    .map(([id]) => id)
  const asked: { query: string; offset: number; limit: number }[] = []
  const search: IdSearch = async (query, offset, limit) => {
    let ids = sorted
    if (query !== BASE) {
      const [, criterion] = (query as { and: [unknown, object] }).and
      const not = 'not' in criterion
      const named = idsIn(
        (not
          ? (criterion as { not: [IdCriterion] }).not[0]
          : criterion) as IdCriterion
      )
      ids = sorted.filter((id) => named.includes(id) !== not)
      asked.push({ query: not ? 'rest' : 'best sellers', offset, limit })
    } else {
      asked.push({ query: 'listing', offset, limit })
    }
    return { ids: ids.slice(offset, offset + limit), total: ids.length }
  }
  return { search, asked }
}

const sold = (...units: [string, number][]): BestSeller[] =>
  units.map(([id, n]) => ({ id, units: n }))

describe('a best-selling page', () => {
  // p1 newest; p6 oldest
  const products: [string, number][] = [
    ['p1', 1],
    ['p2', 2],
    ['p3', 3],
    ['p4', 4],
    ['p5', 5],
    ['p6', 6],
  ]

  it("lists the listing's best sellers first, most units first, then its other products newest first", async () => {
    const { search } = listing(...products)

    assert.deepEqual(
      await bestSellingPage(
        search,
        BASE,
        sold(['p4', 9], ['other-category', 7], ['p2', 5]),
        0,
        10
      ),
      ['p4', 'p2', 'p1', 'p3', 'p5', 'p6']
    )
  })

  it('lists equal units newest first, then by id', async () => {
    const { search } = listing(['b', 3], ['a', 3], ['c', 1], ['d', 5])

    assert.deepEqual(
      await bestSellingPage(
        search,
        BASE,
        sold(['d', 2], ['b', 2], ['a', 2], ['c', 2]),
        0,
        10
      ),
      ['c', 'a', 'b', 'd']
    )
  })

  it('pages across the best sellers and past them, never repeating or skipping a product', async () => {
    const { search, asked } = listing(...products)
    const ranked = sold(['p5', 4], ['p3', 4], ['p6', 1])
    const whole = await bestSellingPage(search, BASE, ranked, 0, 10)

    const paged: string[] = []
    for (let offset = 0; offset < whole.length; offset += 2) {
      paged.push(...(await bestSellingPage(search, BASE, ranked, offset, 2)))
    }

    assert.deepEqual(whole, ['p3', 'p5', 'p6', 'p1', 'p2', 'p4'])
    assert.deepEqual(paged, whole)
    // The rest of page 3 (offset 4) starts past the three best sellers
    assert.deepEqual(asked.at(-1), { query: 'rest', offset: 1, limit: 2 })
  })

  it('reads every best seller the listing holds, 100 a request', async () => {
    const many = Array.from({ length: 250 }, (_, i): [string, number] => [
      `p${String(i).padStart(3, '0')}`,
      i,
    ])
    const { search, asked } = listing(...many)
    const ranked = sold(...many.map(([id], i): [string, number] => [id, i]))

    const page = await bestSellingPage(search, BASE, ranked, 0, 3)

    assert.deepEqual(page, ['p249', 'p248', 'p247'])
    assert.deepEqual(
      asked.map(({ offset, limit }) => [offset, limit]),
      [
        [0, 100],
        [100, 100],
        [200, 100],
      ]
    )
  })

  it('without best sellers, is the listing’s own page', async () => {
    const { search, asked } = listing(...products)

    assert.deepEqual(await bestSellingPage(search, BASE, [], 2, 2), [
      'p3',
      'p4',
    ])
    assert.deepEqual(asked, [{ query: 'listing', offset: 2, limit: 2 }])
  })
})

describe('a best-selling category search', () => {
  /** Product Search and projections that record what they were sent */
  function recordingClient() {
    const post = mock.fn(
      ({ body }: { body: { query: object; limit: number } }) => ({
        execute: async () => {
          const text = JSON.stringify(body.query)
          const ids =
            body.limit === 0
              ? []
              : text.includes('"not"')
                ? ['r1', 'r2']
                : ['b2', 'b1']
          return {
            body: {
              results: ids.slice(0, body.limit).map((id) => ({ id })),
              total: ids.length || 42,
              facets: [],
            },
          }
        },
      })
    )
    const projections = mock.fn<
      (request: { queryArgs: { where: string } }) => unknown
    >(() => ({ execute: async () => ({ body: { results: [] } }) }))
    const client = {
      products: () => ({ search: () => ({ post }) }),
      productProjections: () => ({ get: projections }),
      inStoreKeyWithStoreKeyValue: () => ({
        productTailoring: () => ({
          get: () => ({ execute: async () => ({ body: { results: [] } }) }),
        }),
      }),
    }
    return {
      client,
      bodies: () =>
        post.mock.calls.map(
          (call) => call.arguments[0].body as Record<string, unknown>
        ),
      projectionsAsked: () => projections.mock.calls[0]?.arguments[0].queryArgs,
    }
  }

  it('takes facets and total from the unsorted search, and filters both lookups like the listing', async () => {
    const { client, bodies, projectionsAsked } = recordingClient()
    const assortment = { exact: { field: 'stores', value: 'store-id' } }
    const postFilter = {
      exact: { field: 'variants.attributes.color', value: 'red' },
    }

    const result = await executeFacetedSearch({
      client: client as never,
      baseQuery: BASE,
      countQuery: BASE,
      hasActiveFilters: false,
      postFilters: [postFilter],
      facets: [],
      sortExpressions: buildSortExpressions(
        OPTIONAL_SORT_OPTIONS.BEST_SELLING,
        'en-US',
        { priceCurrency: 'USD', priceCountry: 'US' }
      ),
      language: 'en-US',
      prices: { priceCurrency: 'USD', priceCountry: 'US' },
      storeKey: 'us-store',
      limit: 3,
      offset: 0,
      filterableAttributes: [],
      assortment,
      bestSellers: sold(['b1', 5], ['b2', 3]),
    })

    const [main, ...lookups] = bodies()
    assert.equal(main!.limit, 0)
    assert.equal(result.total, 42)
    assert.equal(lookups.length, 2)
    for (const lookup of lookups) {
      assert.deepEqual(lookup.postFilter, postFilter)
      assert.deepEqual((lookup.query as { and: unknown[] }).and[0], assortment)
      assert.deepEqual(lookup.sort, [
        { field: 'createdAt', order: 'desc' },
        { field: 'id', order: 'asc' },
      ])
    }
    // The page, best sellers first: the cards are read for these ids, in this order
    assert.match(projectionsAsked()?.where ?? '', /"b1", "b2", "r1"/)
  })
})

describe('the commercetools collection service', () => {
  /** Category `c-1` of p-1, p-2 and p-3, whose Product Search records each body; the counter's best seller is p-2 */
  function catalog() {
    const bodies: { query: object; limit: number }[] = []
    const post = ({ body }: { body: { query: object; limit: number } }) => ({
      execute: async () => {
        bodies.push(body)
        const query = JSON.stringify(body.query)
        const ids = query.includes('"not"')
          ? ['p-1', 'p-3']
          : query.includes('"values"')
            ? ['p-2']
            : ['p-1', 'p-2', 'p-3']
        const results = ids.slice(0, body.limit).map((id) => ({ id }))
        return { body: { results, total: ids.length, facets: [] } }
      },
    })
    const projections = mock.fn<
      (request: { queryArgs: { where: string } }) => unknown
    >(() => ({ execute: async () => ({ body: { results: [] } }) }))
    const client = {
      products: () => ({ search: () => ({ post }) }),
      productProjections: () => ({ get: projections }),
      inStoreKeyWithStoreKeyValue: () => ({
        productTailoring: () => ({
          get: () => ({ execute: async () => ({ body: { results: [] } }) }),
        }),
      }),
      categories: () => ({
        get: () => ({
          execute: async () => ({
            body: { results: [{ id: 'c-1', slug: { 'en-US': 'shirts' } }] },
          }),
        }),
      }),
    }
    const bestSellers = mock.fn(async () => sold(['p-2', 5]))
    const collections = new ProductCollectionService(
      client as never,
      { getCurrentLanguage: () => 'en-US' } as never,
      { getFilterableAttributes: async () => [] } as never,
      fakeStores(),
      { counter: { bestSellers } } as never
    )
    return {
      collections,
      bodies,
      bestSellers,
      cardsAskedFor: () =>
        projections.mock.calls[0]?.arguments[0].queryArgs.where,
    }
  }

  it('offers best-selling only with the shop config’s bestSellingDays', () => {
    assert.deepEqual(
      new ProductCollectionService(...offered(undefined)).sorts,
      []
    )
    assert.deepEqual(new ProductCollectionService(...offered({})).sorts, [
      OPTIONAL_SORT_OPTIONS.BEST_SELLING,
    ])
  })

  it("lists the counter's best sellers first when sorted best-selling", async () => {
    const { collections, bodies, bestSellers, cardsAskedFor } = catalog()

    await collections.getProductCollection(
      'shirts',
      1,
      24,
      OPTIONAL_SORT_OPTIONS.BEST_SELLING
    )

    assert.equal(bestSellers.mock.callCount(), 1)
    assert.equal(bodies[0]!.limit, 0)
    assert.match(cardsAskedFor() ?? '', /"p-2", "p-1", "p-3"/)
  })

  it('never asks the counter for another sort, whose search pages itself', async () => {
    const { collections, bodies, bestSellers } = catalog()

    await collections.getProductCollection(
      'shirts',
      1,
      24,
      SORT_OPTIONS.PRICE_ASC
    )

    assert.equal(bestSellers.mock.callCount(), 0)
    assert.deepEqual(
      bodies.map(({ limit }) => limit),
      [24]
    )
  })
})

/** The service's arguments, with best-selling on (a counter) or off */
const offered = (counter: object | undefined) =>
  [
    {},
    { getCurrentLanguage: () => 'en-US' },
    { getFilterableAttributes: async () => [] },
    fakeStores(),
    { counter },
  ] as unknown as ConstructorParameters<typeof ProductCollectionService>
