import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { calledWith, outcomes } from '@core/contracts/testing/mock-calls'
import { CommercetoolsStores, storeAssortment } from '../config/stores'
import {
  assortmentFilter,
  offeredVariants,
  withAssortment,
} from '../helpers/assortment'
import { ProductSearchService } from '../services/product-search.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { fakeStores, fakeStoresAnswering } from './fake-stores'
import { noBestSelling } from './support/fake-sales-project'

const selection = (id: string, mode: string, active: boolean) => ({
  productSelection: { typeId: 'product-selection', id, obj: { id, mode } },
  active,
})
const IN = 'Individual'
const OUT = 'IndividualExclusion'
const STORE_FILTER = { exact: { field: 'stores', value: 'store-id' } }

describe('a store assortment', () => {
  type Setting = ReturnType<typeof selection>
  const kind = (...productSelections: Setting[]) =>
    storeAssortment('us-store', { id: 'store-id', productSelections }).kind

  const cases: [string, Setting[], string][] = [
    ['no selections', [], 'all'],
    ['an active inclusion selection', [selection('a', IN, true)], 'selected'],
    ['an active exclusion selection', [selection('a', OUT, true)], 'selected'],
    [
      'an active one among inactive ones',
      [selection('a', IN, false), selection('b', OUT, true)],
      'selected',
    ],
    [
      'only inactive selections, an inclusion one among them',
      [selection('a', IN, false), selection('b', OUT, false)],
      'none',
    ],
    ['only inactive exclusion selections', [selection('a', OUT, false)], 'all'],
  ]
  for (const [name, selections, expected] of cases) {
    it(`with ${name} is ${expected}`, () => {
      assert.equal(kind(...selections), expected)
    })
  }

  it('leaves it to commercetools when an inactive selection was read without its mode', () => {
    assert.equal(
      kind({
        productSelection: { typeId: 'product-selection', id: 'a' },
        active: false,
      } as Setting),
      'selected'
    )
  })

  /** The stores over a store read that answers, in turn, each of `reads` */
  const storesReading = (...reads: (object | Error)[]) => {
    const execute = outcomes(
      ...reads.map((read) =>
        read instanceof Error ? { reject: read } : { resolve: { body: read } }
      )
    )
    const client = {
      stores: () => ({ withKey: () => ({ get: () => ({ execute }) }) }),
    }
    return new CommercetoolsStores(
      { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } },
      { get: () => undefined } as never,
      { getClient: () => client } as never
    )
  }

  describe('when the store read fails', () => {
    afterEach(() => mock.restoreAll())

    it('fails, rather than offer the whole catalog, while the store was never read', async () => {
      mock.method(Logger.prototype, 'warn', () => {})
      const down = new Error('down')

      await assert.rejects(
        storesReading(down).assortment('en-US'),
        (error) => error === down
      )
    })

    it('keeps the assortment read before', async () => {
      mock.method(Logger.prototype, 'warn', () => {})
      mock.timers.enable({ apis: ['Date'] })
      const stores = storesReading(
        { id: 'store-id', productSelections: [selection('a', IN, true)] },
        new Error('down')
      )

      await stores.assortment('en-US')
      mock.timers.tick(5 * 60_000)
      assert.equal((await stores.assortment('en-US')).kind, 'selected')
    })
  })

  it('names the store, its id and its selections', () => {
    assert.deepEqual(
      storeAssortment('us-store', {
        id: 'store-id',
        productSelections: [selection('a', IN, true)],
      }),
      {
        kind: 'selected',
        storeId: 'store-id',
        storeKey: 'us-store',
        selections: [{ id: 'a', active: true, mode: IN }],
      }
    )
  })

  it('is read with the store, its selections expanded for their mode', async () => {
    const get = mock.fn<(request?: unknown) => unknown>(() => ({
      execute: async () => ({
        body: { id: 'store-id', productSelections: [selection('a', IN, true)] },
      }),
    }))
    const client = { stores: () => ({ withKey: () => ({ get }) }) }
    const stores = new CommercetoolsStores(
      { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } },
      { get: () => undefined } as never,
      { getClient: () => client } as never
    )

    assert.equal((await stores.assortment('en-US')).kind, 'selected')
    await stores.priceSelection('en-US')
    assert.equal(get.mock.callCount(), 1)
    assert.ok(
      calledWith(get, {
        queryArgs: { expand: ['productSelections[*].productSelection'] },
      })
    )
  })
})

describe('the assortment filter', () => {
  const selected = storeAssortment('us-store', {
    id: 'store-id',
    productSelections: [selection('a', IN, true)],
  })

  it("is Product Search's stores criterion with the store's id", () => {
    assert.deepEqual(assortmentFilter(selected), STORE_FILTER)
  })

  it('is none for a store with the whole catalog', () => {
    assert.equal(assortmentFilter({ kind: 'all' }), undefined)
  })

  it('leads the query, joined into its own and', () => {
    const text = { wildcard: { field: 'name', value: 'a*' } }
    const sale = { exists: { field: 'variants.prices.discounted' } }

    assert.deepEqual(withAssortment(text, STORE_FILTER), {
      and: [STORE_FILTER, text],
    })
    assert.deepEqual(withAssortment({ and: [text, sale] }, STORE_FILTER), {
      and: [STORE_FILTER, text, sale],
    })
    assert.equal(withAssortment(text, undefined), text)
  })
})

/** A store with an active selection, or without any */
const withSelection = () =>
  fakeStoresAnswering({
    id: 'store-id',
    productSelections: [selection('a', IN, true)],
  })

/** A client whose Product Search and projections answer one product, recording the search bodies */
function searchClient() {
  const post = mock.fn<(request: { body: { query: unknown } }) => unknown>(
    () => ({
      execute: async () => ({
        body: { results: [{ id: 'p-1' }], total: 1, facets: [] },
      }),
    })
  )
  const execute = async () => ({ body: { results: [] } })
  return {
    client: {
      products: () => ({ search: () => ({ post }) }),
      productProjections: () => ({ get: () => ({ execute }) }),
      categories: () => ({
        get: () => ({
          execute: async () => ({
            body: { results: [{ id: 'c-1', slug: { 'en-US': 'shirts' } }] },
          }),
        }),
      }),
    },
    queries: () => post.mock.calls.map((call) => call.arguments[0].body.query),
  }
}

const language = { getCurrentLanguage: () => 'en-US' }
const noAttributes = { getFilterableAttributes: async () => [] }

const REQUESTS: [
  string,
  (client: object, stores: CommercetoolsStores) => Promise<unknown>,
][] = [
  [
    'listing',
    (client: object, stores: CommercetoolsStores) =>
      new ProductCollectionService(
        client as never,
        language as never,
        noAttributes as never,
        stores,
        noBestSelling
      ).getProductCollection('shirts', 1, 24, undefined, undefined, true),
  ],
  [
    'search',
    (client: object, stores: CommercetoolsStores) =>
      new ProductSearchService(
        client as never,
        language as never,
        noAttributes as never,
        stores
      ).searchProducts({ query: 'shirt', faceted: true, saleOnly: true }),
  ],
  [
    'suggest',
    (client: object, stores: CommercetoolsStores) =>
      new ProductSearchService(
        client as never,
        language as never,
        noAttributes as never,
        stores
      ).searchProducts({ query: 'shirt' }),
  ],
]

for (const [name, request] of REQUESTS) {
  describe(`the ${name} request`, () => {
    it("adds the store's assortment filter, first, to each Product Search query for a store with selections", async () => {
      const { client, queries } = searchClient()

      await request(client, withSelection())

      assert.ok(queries().length > 0)
      for (const query of queries()) {
        assert.deepEqual((query as { and: unknown[] }).and[0], STORE_FILTER)
      }
    })

    it('adds none for a store without selections', async () => {
      const { client, queries } = searchClient()

      await request(client, fakeStores())

      assert.ok(queries().length > 0)
      assert.ok(!JSON.stringify(queries()).includes('"stores"'))
    })
  })
}

describe('the variants of a product the store offers', () => {
  afterEach(() => mock.restoreAll())

  /** Which of SKUs A and B the store offers under one inclusion assignment of this variant selection type */
  async function offered(type: string) {
    const answer = (body: unknown) => ({ execute: async () => ({ body }) })
    const client = {
      inStoreKeyWithStoreKeyValue: () => ({
        productProjections: () => ({
          withId: () => ({ head: () => answer(undefined) }),
        }),
        productSelectionAssignments: () => ({
          get: () =>
            answer({
              results: [
                {
                  product: { typeId: 'product', id: 'p-1' },
                  productSelection: { typeId: 'product-selection', id: 'a' },
                  variantSelection: { type, skus: ['A'] },
                },
              ],
            }),
        }),
      }),
    }
    const assortment = await withSelection().assortment('en-US')
    const isOffered = await offeredVariants(client as never, assortment, 'p-1')
    return ['A', 'B'].filter((sku) => isOffered?.(sku))
  }

  for (const [type, skus] of [
    ['includeOnly', ['A']],
    ['inclusion', ['A']],
    ['includeAllExcept', ['B']],
    ['exclusion', ['B']],
  ] as const) {
    it(`follow a ${type} selection`, async () => {
      assert.deepEqual(await offered(type), skus)
    })
  }

  it('are all of them for a selection type it does not know, which is logged once', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})

    assert.deepEqual(await offered('someday'), ['A', 'B'])
    assert.ok(
      calledWith(
        warn,
        'Variant selection type "someday" is unknown: its variants are not filtered'
      )
    )
    assert.equal(warn.mock.callCount(), 1)
  })
})
