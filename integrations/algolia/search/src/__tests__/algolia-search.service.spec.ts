import { beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { AlgoliaSearchService } from '../algolia-search.service'
import { createAlgoliaClient } from '../create-algolia-client'

type Answer = { status: number; content: string; isTimedOut: boolean }
type Request = { url: string; data?: string | Uint8Array }

/** Every host answers what `answer` gives for the request: the shop's client, on a requester the test controls. */
let answer: (request: Request) => Answer
const send = mock.fn(async (request: Request) => answer(request))

const bodyOf = ({ data }: Request) =>
  typeof data === 'string' ? data : new TextDecoder().decode(data)

const ok = (body: unknown): Answer => ({
  status: 200,
  content: JSON.stringify(body),
  isTimedOut: false,
})
const NO_HITS = ok({ hits: [], nbHits: 0, page: 0, facets: {} })
const SETTINGS = ok({ userData: { filterableAttributes: [] } })
/** Algolia's real answer to a restriction on an attribute the index does not search. */
const refused = (
  attribute: string,
  message = `invalid setting for restrictSearchableAttributes, attribute ${attribute} is not in searchableAttributes setting`
): Answer => ({
  status: 400,
  content: JSON.stringify({ message, status: 400 }),
  isTimedOut: false,
})

/** The searchable attributes each query sent restricted the search to. */
const restrictions = () =>
  send.mock.calls
    .map(({ arguments: [request] }) => request)
    .filter((request) => request.url.includes('/query'))
    .map(
      (request) =>
        (
          JSON.parse(bodyOf(request) || '{}') as {
            restrictSearchableAttributes?: string[]
          }
        ).restrictSearchableAttributes
    )

/** The search parameters of each query sent, in order. */
const queries = () =>
  send.mock.calls
    .map(({ arguments: [request] }) => request)
    .filter((request) => request.url.includes('/query'))
    .map(
      (request) =>
        JSON.parse(bodyOf(request)) as {
          hitsPerPage?: number
          facets?: string[]
          numericFilters?: string[]
        }
    )

/** The page index each results query sent asked for. */
const pages = () =>
  send.mock.calls
    .map(({ arguments: [request] }) => request)
    .filter((request) => request.url.includes('/query'))
    .map((request) => (JSON.parse(bodyOf(request)) as { page?: number }).page)
    .filter((page) => page !== undefined)

const newService = () => {
  const { client, indexName } = createAlgoliaClient({
    appId: 'APP',
    searchApiKey: 'key',
    indexName: 'products',
  })
  // The transporter calls send() on the requester it holds, read at each request
  mock.method(client.transporter.requester, 'send', send)
  return new AlgoliaSearchService(client, indexName)
}

beforeEach(() => send.mock.resetCalls())

describe('AlgoliaSearchService.searchProducts', () => {
  it("ranges in the currency of the main query's hits, with its ISO 4217 decimal places", async () => {
    answer = (request) => {
      if (request.url.includes('/settings')) {
        return SETTINGS
      }
      const body = JSON.parse(bodyOf(request) || '{}') as {
        hitsPerPage?: number
      }
      // The stats query asks for no hits; only the main query has them
      return body.hitsPerPage === 0
        ? ok({
            hits: [],
            nbHits: 2,
            page: 0,
            facets: {},
            facets_stats: {
              price_de_DE_currentCentAmount: { min: 1200, max: 5000 },
            },
          })
        : ok({
            hits: [
              {
                objectID: 'p-1',
                price_de_DE_centAmount: 1200,
                price_de_DE_currency: 'JPY',
                price_de_DE_fractionDigits: 2,
              },
            ],
            nbHits: 1,
            page: 0,
            facets: {},
          })
    }

    const { priceRange } = await newService().searchProducts({
      query: 'trousers',
      language: 'de-DE',
    })

    assert.deepEqual(priceRange, {
      minPriceInCents: 1200,
      maxPriceInCents: 5000,
      currency: 'JPY',
      fractionDigits: 0,
    })
  })

  it('filters Min and Max and ranges on the price after product discounts, as category pages do', async () => {
    answer = (request) =>
      request.url.includes('/settings') ? SETTINGS : NO_HITS

    await newService().searchProducts({
      query: 'trousers',
      language: 'de-DE',
      priceMin: 1000,
      priceMax: 5000,
      saleOnly: true,
    })

    const [main, ...others] = queries()
    assert.deepEqual(main.numericFilters, [
      'price_de_DE_currentCentAmount >= 1000',
      'price_de_DE_currentCentAmount <= 5000',
      'price_de_DE_discountedCentAmount > 0',
    ])
    const stats = others.find((query) => query.facets?.length === 1)
    assert.deepEqual(stats?.facets, ['price_de_DE_currentCentAmount'])
    // The range spans the products the other filters leave, whatever Min and Max say
    assert.deepEqual(stats?.numericFilters, [
      'price_de_DE_discountedCentAmount > 0',
    ])
  })

  it("searches the names and the search keywords of the shopper's language", async () => {
    answer = (request) =>
      request.url.includes('/settings') ? SETTINGS : NO_HITS

    await newService().searchProducts({ query: 'trousers', language: 'de-DE' })

    assert.ok(restrictions().length > 0)
    for (const restriction of restrictions()) {
      assert.deepEqual(restriction, ['name_de_DE', 'searchKeywords_de_DE'])
    }
  })

  for (const { limit, page, index } of [
    { limit: 24, page: 3, index: 2 },
    { limit: 24, page: 42, index: 41 },
    { limit: 24, page: 3_000, index: 41 },
    { limit: 100, page: 11, index: 9 },
  ]) {
    it(`says that 1,000 results can be paged, and asks for page index ${index} for page ${page} at ${limit} a page`, async () => {
      answer = (request) =>
        request.url.includes('/settings')
          ? SETTINGS
          : ok({ hits: [], nbHits: 50_000, page: 0, facets: {} })

      const { total, maxPageableResults } = await newService().searchProducts({
        query: 'shirt',
        language: 'en-US',
        limit,
        page,
      })

      assert.deepEqual([total, maxPageableResults], [50_000, 1_000])
      assert.deepEqual(pages(), [index])
    })
  }

  it('searches the names alone in an index synced before it had keywords', async () => {
    answer = (request) => {
      if (request.url.includes('/settings')) {
        return SETTINGS
      }
      return bodyOf(request).includes('searchKeywords_en_US')
        ? refused('searchKeywords_en_US')
        : NO_HITS
    }
    const service = newService()

    const first = await service.searchProducts({
      query: 'pants',
      language: 'en-US',
    })
    assert.equal(first.total, 0)
    send.mock.resetCalls()
    await service.searchProducts({ query: 'pants', language: 'en-US' })

    assert.ok(restrictions().length > 0)
    for (const restriction of restrictions()) {
      assert.deepEqual(restriction, ['name_en_US'])
    }
  })

  it('searches the names alone when Algolia words the refusal differently', async () => {
    answer = (request) => {
      if (request.url.includes('/settings')) {
        return SETTINGS
      }
      return bodyOf(request).includes('searchKeywords_en_US')
        ? refused(
            'searchKeywords_en_US',
            'Unknown attribute: searchKeywords_en_US'
          )
        : NO_HITS
    }

    const result = await newService().searchProducts({
      query: 'pants',
      language: 'en-US',
    })
    assert.equal(result.total, 0)
    assert.deepEqual(restrictions().at(-1), ['name_en_US'])
  })

  it('passes on any other refusal', async () => {
    answer = (request) =>
      request.url.includes('/settings') ? SETTINGS : refused('price_en_US')

    await assert.rejects(
      newService().searchProducts({ query: 'pants', language: 'en-US' }),
      (error: { status?: number }) => error.status === 400
    )
  })
})
