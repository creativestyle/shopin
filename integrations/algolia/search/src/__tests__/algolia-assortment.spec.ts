import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { AlgoliaSearchService } from '../algolia-search.service'
import {
  buildAlgoliaAssortmentFilter,
  outOfAssortmentLanguages,
  parseStoreKeys,
} from '../mappers/algolia-assortment'

const STORE_KEYS_HINT = /COMMERCETOOLS_STORE_KEYS or pass --store-keys/

describe('buildAlgoliaAssortmentFilter', () => {
  it('hides the products the language store does not sell, with a negative filter', () => {
    assert.deepEqual(buildAlgoliaAssortmentFilter('de-DE'), [
      'outOfAssortmentLanguages:-de_DE',
    ])
    assert.deepEqual(buildAlgoliaAssortmentFilter('en-US'), [
      'outOfAssortmentLanguages:-en_US',
    ])
  })
})

describe('outOfAssortmentLanguages', () => {
  it('lists the languages whose store selections leave the product out', () => {
    const selections = {
      'en-US': [],
      'de-DE': [
        {
          mode: 'IndividualExclusion' as const,
          active: true,
          products: { hidden: {} },
        },
      ],
    }
    assert.deepEqual(outOfAssortmentLanguages(selections, 'hidden'), ['de_DE'])
    assert.deepEqual(outOfAssortmentLanguages(selections, 'other'), [])
  })

  it('leaves out of an inclusion store every product it does not include', () => {
    const selections = {
      'en-US': [
        { mode: 'Individual' as const, active: true, products: { kept: {} } },
      ],
    }
    assert.deepEqual(outOfAssortmentLanguages(selections, 'kept'), [])
    assert.deepEqual(outOfAssortmentLanguages(selections, 'other'), ['en_US'])
  })

  it('lists no language without store selections', () => {
    assert.deepEqual(outOfAssortmentLanguages({}, 'any'), [])
  })
})

describe('parseStoreKeys', () => {
  const LANGUAGES = ['en-US', 'de-DE']

  it("reads each language's store key", () => {
    assert.deepEqual(
      parseStoreKeys(' en-US:us-store , de-DE:eu-store ', LANGUAGES),
      { 'en-US': 'us-store', 'de-DE': 'eu-store' }
    )
  })

  for (const raw of [
    'en-US:us-store,de-DE',
    'en-US:us-store,de-DE:eu:x',
    ':us-store',
  ]) {
    it(`refuses the malformed pairs in "${raw}"`, () => {
      assert.throws(() => parseStoreKeys(raw, LANGUAGES), {
        message: /is not language:storeKey/,
      })
      assert.throws(() => parseStoreKeys(raw, LANGUAGES), {
        message: STORE_KEYS_HINT,
      })
    })
  }

  it('refuses a language given twice', () => {
    assert.throws(() => parseStoreKeys('en-US:a,en-US:b,de-DE:c', LANGUAGES), {
      message: /"en-US" is given twice/,
    })
  })

  for (const raw of [undefined, '', 'en-US:us-store']) {
    it(`refuses "${raw}", which leaves a language without a store`, () => {
      assert.throws(() => parseStoreKeys(raw, LANGUAGES), {
        message: /No commercetools Store for .*de-DE/,
      })
      assert.throws(() => parseStoreKeys(raw, LANGUAGES), {
        message: STORE_KEYS_HINT,
      })
    })
  }
})

describe('AlgoliaSearchService store assortment', () => {
  function createService() {
    type Search = (request: {
      searchParams: { facetFilters?: unknown }
    }) => Promise<unknown>
    const searchSingleIndex = mock.fn<Search>(async () => ({
      hits: [],
      nbHits: 0,
      facets: {},
    }))
    const client = {
      searchSingleIndex,
      getSettings: mock.fn(async () => ({})),
    }
    const service = new AlgoliaSearchService(client as never, 'products')
    const sentFacetFilters = () =>
      searchSingleIndex.mock.calls.map(
        (call) => call.arguments[0].searchParams.facetFilters
      )
    return { service, sentFacetFilters }
  }

  const holdsFilter = (facetFilters: unknown, filter: string) =>
    Array.isArray(facetFilters) &&
    facetFilters.some(
      (group) =>
        Array.isArray(group) && group.length === 1 && group[0] === filter
    )

  it('filters every search query by the language store', async () => {
    const { service, sentFacetFilters } = createService()
    await service.searchProducts({ query: 'shirt', language: 'de-DE' })
    const sent = sentFacetFilters()
    assert.ok(sent.length > 0)
    for (const facetFilters of sent) {
      assert.ok(holdsFilter(facetFilters, 'outOfAssortmentLanguages:-de_DE'))
    }
  })

  it('keeps the store filter beside the shopper filters', async () => {
    const { service, sentFacetFilters } = createService()
    await service.searchProducts({
      query: 'shirt',
      language: 'en-US',
      saleOnly: true,
    })
    const sent = sentFacetFilters()
    // The main query, the unfiltered facet query and the price range
    assert.equal(sent.length, 3)
    for (const facetFilters of sent) {
      assert.ok(holdsFilter(facetFilters, 'outOfAssortmentLanguages:-en_US'))
    }
  })

  it('filters suggestions by the language store', async () => {
    const { service, sentFacetFilters } = createService()
    await service.getSuggestions('shi', 'de-DE')
    assert.deepEqual(sentFacetFilters(), [
      [['outOfAssortmentLanguages:-de_DE']],
    ])
  })
})
