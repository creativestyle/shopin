import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { SORT_OPTIONS, type SortOption } from '@config/constants'
import type { CommercetoolsStores } from '../config/stores'
import { extractPriceRange } from '../mappers/product-collection'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductSearchService } from '../services/product-search.service'
import { fakeStores } from './fake-stores'

const P = 'variants.prices'
const none = (field: string) => ({
  not: [{ exists: { field: `${P}.${field}` } }],
})

/** The prices a card of `language`'s store can show: its currency, its country or none, the channel or none */
function scope(currency: string, country: string, channel?: string) {
  return [
    { exact: { field: `${P}.currencyCode`, value: currency } },
    {
      or: [
        { exact: { field: `${P}.country`, value: country } },
        none('country'),
      ],
    },
    channel
      ? {
          or: [
            { exact: { field: `${P}.channel`, value: channel } },
            none('channel'),
          ],
        }
      : none('channel'),
    none('customerGroup'),
  ]
}

interface SearchBody {
  query: unknown
  postFilter?: unknown
  sort?: { field: string; filter?: unknown }[]
  facets?: Record<string, { name: string; filter?: unknown }>[]
}

/** A client whose Product Search answers one product, recording the search bodies */
function searchClient() {
  const post = mock.fn<(request: { body: SearchBody }) => unknown>(() => ({
    execute: async () => ({
      body: { results: [{ id: 'p-1' }], total: 1, facets: [] },
    }),
  }))
  const execute = async () => ({ body: { results: [] } })
  return {
    client: {
      products: () => ({ search: () => ({ post }) }),
      productProjections: () => ({ get: () => ({ execute }) }),
      productTailoring: () => ({ get: () => ({ execute }) }),
      categories: () => ({
        get: () => ({
          execute: async () => ({
            body: {
              results: [
                { id: 'c-1', slug: { 'en-US': 'shirts', 'de-DE': 'hemden' } },
              ],
            },
          }),
        }),
      }),
    },
    bodies: () => post.mock.calls.map((call) => call.arguments[0].body),
  }
}

interface Listing {
  sort?: SortOption
  saleOnly?: boolean
  priceMin?: number
  priceMax?: number
}

const noAttributes = { getFilterableAttributes: async () => [] }

const REQUESTS: [
  string,
  (
    client: object,
    language: string,
    stores: CommercetoolsStores,
    listing: Listing
  ) => Promise<unknown>,
][] = [
  [
    'category listing',
    (client, language, stores, { sort, saleOnly, priceMin, priceMax }) =>
      new ProductCollectionService(
        client as never,
        { getCurrentLanguage: () => language } as never,
        noAttributes as never,
        stores
      ).getProductCollection(
        language === 'de-DE' ? 'hemden' : 'shirts',
        1,
        24,
        sort,
        undefined,
        saleOnly,
        priceMin,
        priceMax
      ),
  ],
  [
    'search results',
    (client, language, stores, listing) =>
      new ProductSearchService(
        client as never,
        { getCurrentLanguage: () => language } as never,
        noAttributes as never,
        stores
      ).searchProducts({ query: 'shirt', faceted: true, ...listing }),
  ],
]

const STORES: [string, string, string, string, string?][] = [
  ['en-US', 'USD', 'US', 'no channel'],
  ['de-DE', 'EUR', 'DE', 'no channel'],
  ['de-DE', 'EUR', 'DE', 'a distribution channel', 'eu-channel'],
]

for (const [name, request] of REQUESTS) {
  for (const [language, currency, country, channelName, channel] of STORES) {
    describe(`the ${name} of the ${language} store with ${channelName}`, () => {
      const stores = () => (channel ? fakeStores(channel) : fakeStores())
      const inScope = scope(currency, country, channel)
      const run = async (listing: Listing) => {
        const { client, bodies } = searchClient()
        await request(client, language, stores(), listing)
        const [main] = bodies()
        assert.ok(main, 'no Product Search request')
        return { main, all: bodies() }
      }

      it("facets the price as the lowest and highest amount of the store's prices only", async () => {
        const { all } = await run({})
        for (const body of all) {
          const price = body.facets?.find(
            (f) => f.stats?.name === 'price-facet'
          )
          assert.deepEqual(price, {
            stats: {
              name: 'price-facet',
              field: `${P}.centAmount`,
              filter: { and: inScope },
            },
          })
        }
      })

      for (const sort of [SORT_OPTIONS.PRICE_ASC, SORT_OPTIONS.PRICE_DESC]) {
        it(`sorts ${sort} by the store's prices only`, async () => {
          const { main } = await run({ sort })
          assert.deepEqual(main.sort?.[0], {
            field: `${P}.centAmount`,
            order: sort === SORT_OPTIONS.PRICE_ASC ? 'asc' : 'desc',
            filter: { and: inScope },
          })
        })
      }

      it("lists on sale only the products discounted in the store's prices", async () => {
        const { all } = await run({ saleOnly: true })
        const sale = {
          and: [...inScope, { exists: { field: `${P}.discounted` } }],
        }
        for (const body of all) {
          const query = JSON.stringify(body.query)
          assert.ok(query.includes(JSON.stringify(sale)), query)
          // no discount condition outside the store's prices
          assert.equal(
            query.split('"exists":{"field":"variants.prices.discounted"')
              .length,
            2,
            query
          )
        }
      })

      it("filters the price range on the store's prices only", async () => {
        const { main } = await run({ priceMin: 1000, priceMax: 5000 })
        assert.deepEqual(main.postFilter, {
          and: [
            ...inScope,
            { range: { field: `${P}.centAmount`, gte: 1000, lte: 5000 } },
          ],
        })
      })
    })
  }
}

describe('commercetools extractPriceRange', () => {
  it("is the price stats facet's lowest and highest amount", () => {
    assert.deepEqual(
      extractPriceRange([
        { name: 'color-facet', buckets: [] } as never,
        { name: 'price-facet', min: 1200, max: 5000, count: 4 } as never,
      ]),
      { minPriceInCents: 1200, maxPriceInCents: 5000 }
    )
  })

  it('is none when no price is in scope', () => {
    assert.equal(
      extractPriceRange([{ name: 'price-facet', count: 0, sum: 0 } as never]),
      undefined
    )
    assert.equal(extractPriceRange([]), undefined)
    assert.equal(extractPriceRange(undefined), undefined)
  })
})
