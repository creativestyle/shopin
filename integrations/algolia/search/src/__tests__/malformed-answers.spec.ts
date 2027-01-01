import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  malformedAnswerContract,
  type MalformedAnswerTarget,
} from '@core/integration-kit/testing'
import { AlgoliaSearchService } from '../algolia-search.service'
import { createAlgoliaClient } from '../create-algolia-client'

type Query = { page?: number; facets?: string[] }
type Change = Parameters<MalformedAnswerTarget['open']>[0]

const HIT = {
  objectID: 'p-1',
  name_en_US: 'Blue shirt',
  slug: { 'en-US': 'blue-shirt' },
  variantId: '1',
  variantCount: 3,
  imageUrl: 'https://images.example/shirt.jpg',
  imageAlt: 'A blue shirt',
  price_en_US_centAmount: 1299,
  price_en_US_currency: 'USD',
  price_en_US_fractionDigits: 2,
  price_en_US_discountedCentAmount: 999,
  price_en_US_rrpCentAmount: 1499,
  price_en_US_omnibusCentAmount: 1199,
}
const ANSWERS = {
  settings: {
    userData: {
      filterableAttributes: [
        { name: 'color', label: { 'en-US': 'Color' }, fieldType: 'text' },
      ],
    },
  },
  results: { hits: [HIT], nbHits: 1, facets: { attr_color: { Blue: 1 } } },
  counts: { hits: [], facets: { attr_color: { Blue: 1, Red: 2 } } },
  priceStats: {
    hits: [],
    facets_stats: { price_en_US_centAmount: { min: 999, max: 4999 } },
  },
  suggestions: { hits: [HIT] },
}

/** Which of the answers a request asks for. */
function asked(url: string, query: Query): keyof typeof ANSWERS {
  if (url.includes('/settings')) {
    return 'settings'
  }
  if (!query.facets) {
    return 'suggestions'
  }
  if (query.page !== undefined) {
    return 'results'
  }
  return query.facets.includes('attr_color') ? 'counts' : 'priceStats'
}

/** The shop's client on an Algolia that gives ANSWERS, each passed through `change`. */
function open(change: Change) {
  const { client, indexName } = createAlgoliaClient(
    { appId: 'APP', searchApiKey: 'key', indexName: 'products' },
    {
      send: async ({ url, data }) => {
        const name = asked(url, JSON.parse(String(data ?? '{}')) as Query)
        const content = JSON.stringify(change(name, ANSWERS[name]))
        return { status: 200, content, isTimedOut: false }
      },
    }
  )
  const service = new AlgoliaSearchService(client, indexName)
  return {
    searchProducts: () =>
      service.searchProducts({
        query: 'shirt',
        language: 'en-US',
        filters: { color: ['Blue'] },
      }),
    getSuggestions: () => service.getSuggestions('blue', 'en-US'),
  }
}

describe('a malformed Algolia answer', () => {
  it('is refused, never partly mapped; only unreadable settings leave out the filters', async () => {
    assert.deepEqual(
      await malformedAnswerContract({ open, tolerated: ['settings'] }),
      []
    )
  })

  it('is refused when a price comes as text, naming the call and the field but not the value', async () => {
    const hit = { ...HIT, price_en_US_centAmount: '12.99' }
    const { searchProducts } = open((name, answer) =>
      name === 'results' ? { ...ANSWERS.results, hits: [hit] } : answer
    )

    await assert.rejects(searchProducts(), {
      name: 'PlatformAnswerError',
      code: 'algolia search.results hits.0.price_en_US_centAmount invalid_type',
    })
  })

  it('keeps answering for a product without a price, an image or a name in the language', async () => {
    const { searchProducts } = open((name, answer) =>
      name === 'results'
        ? { hits: [{ objectID: 'p-2', name_en_US: null }], nbHits: 1 }
        : answer
    )

    const { products, total } = await searchProducts()
    assert.deepEqual([products[0]?.id, total], ['p-2', 1])
  })
})
