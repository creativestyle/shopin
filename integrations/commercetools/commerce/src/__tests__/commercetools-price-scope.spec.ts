import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { SORT_OPTIONS, type SortOption } from '@config/constants'
import type { CommercetoolsStores } from '../config/stores'
import {
  centAmountDigits,
  extractPriceRange,
} from '../mappers/product-collection'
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

/** A published product whose master variant is priced in `currency` with `fractionDigits` */
function projection(
  currency: string,
  fractionDigits: number,
  type = 'centPrecision'
) {
  return {
    id: 'p-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    name: { 'en-US': 'Shirt', 'de-DE': 'Hemd' },
    slug: { 'en-US': 'shirt', 'de-DE': 'hemd' },
    masterVariant: {
      id: 1,
      price: {
        id: 'price-1',
        value: {
          type,
          currencyCode: currency,
          centAmount: 990,
          fractionDigits,
        },
      },
    },
  } as never
}

interface SearchBody {
  query: unknown
  postFilter?: unknown
  sort?: { field: string; filter?: unknown }[]
  facets?: Record<string, { name: string; filter?: unknown }>[]
}

/** A client whose Product Search answers one product and `facets`, and its projections `projections`, recording the search bodies */
function searchClient(
  { facets = [], projections = [] } = {} as {
    facets?: object[]
    projections?: object[]
  }
) {
  const post = mock.fn<(request: { body: SearchBody }) => unknown>(() => ({
    execute: async () => ({
      body: { results: [{ id: 'p-1' }], total: 1, facets },
    }),
  }))
  const execute = async () => ({ body: { results: projections } })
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

      it("facets the price as the lowest and highest amount the store's prices show", async () => {
        const { all } = await run({})
        for (const body of all) {
          const price = body.facets?.find(
            (f) => f.stats?.name === 'price-facet'
          )
          assert.deepEqual(price, {
            stats: {
              name: 'price-facet',
              field: `${P}.currentCentAmount`,
              filter: { and: inScope },
            },
          })
        }
      })

      for (const sort of [SORT_OPTIONS.PRICE_ASC, SORT_OPTIONS.PRICE_DESC]) {
        it(`sorts ${sort} by the amount the store's prices show`, async () => {
          const { main } = await run({ sort })
          assert.deepEqual(main.sort?.[0], {
            field: `${P}.currentCentAmount`,
            order: sort === SORT_OPTIONS.PRICE_ASC ? 'asc' : 'desc',
            filter: { and: inScope },
          })
        })
      }

      it("lists on sale only the products discounted in the store's prices, after the facets, and counts the facets' values on sale", async () => {
        const { all } = await run({ saleOnly: true })
        const [main, counts] = all
        const sale = {
          and: [
            ...inScope,
            { exact: { field: `${P}.discounted`, value: true } },
          ],
        }
        // A sale condition in the query would leave out the facets no discounted product has
        assert.ok(
          !JSON.stringify(main?.query).includes(`${P}.discounted`),
          JSON.stringify(main?.query)
        )
        assert.deepEqual(main?.postFilter, sale)
        for (const filter of [main?.postFilter, counts?.query]) {
          const text = JSON.stringify(filter)
          assert.ok(text.includes(JSON.stringify(sale)), text)
          // no discount condition outside the store's prices
          assert.equal(
            text.split('"field":"variants.prices.discounted"').length,
            2,
            text
          )
        }
      })

      it("filters the price range on the amount the store's prices show", async () => {
        const { main } = await run({ priceMin: 1000, priceMax: 5000 })
        assert.deepEqual(main.postFilter, {
          and: [
            ...inScope,
            {
              range: { field: `${P}.currentCentAmount`, gte: 1000, lte: 5000 },
            },
          ],
        })
      })

      it('filters equal price bounds as the one amount, which commercetools takes as a range below the next', async () => {
        const { main } = await run({ priceMin: 2610, priceMax: 2610 })
        assert.deepEqual(main.postFilter, {
          and: [
            ...inScope,
            {
              range: { field: `${P}.currentCentAmount`, gte: 2610, lt: 2611 },
            },
          ],
        })
      })

      it(`ranges in ${currency}, with the decimal places of a listed price`, async () => {
        const { client } = searchClient({
          facets: [{ name: 'price-facet', min: 990, max: 18990, count: 2 }],
          projections: [projection(currency, 3)],
        })
        const answer = (await request(client, language, stores(), {})) as {
          priceRange?: unknown
        }
        assert.deepEqual(answer.priceRange, {
          minPriceInCents: 990,
          maxPriceInCents: 18990,
          currency,
          fractionDigits: 3,
        })
      })

      it(`ranges in ${currency} with its ISO 4217 decimal places when no product is listed`, async () => {
        const { client } = searchClient({
          facets: [{ name: 'price-facet', min: 990, max: 18990, count: 2 }],
        })
        const answer = (await request(client, language, stores(), {})) as {
          priceRange?: unknown
        }
        assert.deepEqual(answer.priceRange, {
          minPriceInCents: 990,
          maxPriceInCents: 18990,
          currency,
          fractionDigits: 2,
        })
      })
    })
  }
}

describe('commercetools extractPriceRange', () => {
  const EUR = { currency: 'EUR', fractionDigits: 2 }

  it("is the price stats facet's lowest and highest amount, in the money given", () => {
    assert.deepEqual(
      extractPriceRange(
        [
          { name: 'color-facet', buckets: [] } as never,
          { name: 'price-facet', min: 1200, max: 5000, count: 4 } as never,
        ],
        EUR
      ),
      { minPriceInCents: 1200, maxPriceInCents: 5000, ...EUR }
    )
  })

  it('is none when no price is in scope', () => {
    assert.equal(
      extractPriceRange(
        [{ name: 'price-facet', count: 0, sum: 0 } as never],
        EUR
      ),
      undefined
    )
    assert.equal(extractPriceRange([], EUR), undefined)
    assert.equal(extractPriceRange(undefined, EUR), undefined)
  })
})

describe('commercetools centAmountDigits', () => {
  it("is a listed cent precision price's decimal places in the currency", () => {
    assert.equal(
      centAmountDigits([projection('USD', 2), projection('EUR', 3)], 'EUR'),
      3
    )
  })

  it("passes over a high precision price, whose decimal places are not its cent amount's", () => {
    assert.equal(
      centAmountDigits([projection('EUR', 5, 'highPrecision')], 'EUR'),
      2
    )
  })

  it("is the currency's ISO 4217 decimal places when no price in it is listed", () => {
    assert.equal(centAmountDigits([], 'JPY'), 0)
    assert.equal(centAmountDigits([projection('EUR', 2)], 'KWD'), 3)
    assert.equal(centAmountDigits([], 'HUF'), 2)
  })
})
