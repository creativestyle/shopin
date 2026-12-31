import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { AlgoliaSearchService } from '../algolia-search.service'
import {
  buildAlgoliaAssortmentFilter,
  outOfAssortmentLanguages,
  parseStoreKeyPairs,
  resolveStoreKeys,
  shopConfigStoreKeys,
} from '../mappers/algolia-assortment'

const STORE_KEYS_HINT =
  /storeKeys in the shop config's commercetools commerce options, COMMERCETOOLS_STORE_KEYS or --store-keys/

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

describe('parseStoreKeyPairs', () => {
  it("reads each language's store key", () => {
    assert.deepEqual(
      parseStoreKeyPairs(' en-US:us-store , de-DE:eu-store ', '--store-keys'),
      { 'en-US': 'us-store', 'de-DE': 'eu-store' }
    )
    assert.deepEqual(parseStoreKeyPairs(undefined, '--store-keys'), {})
  })

  for (const raw of [
    'en-US:us-store,de-DE',
    'en-US:us-store,de-DE:eu:x',
    ':us-store',
  ]) {
    it(`refuses the malformed pairs in "${raw}", naming where they come from`, () => {
      assert.throws(() => parseStoreKeyPairs(raw, 'COMMERCETOOLS_STORE_KEYS'), {
        message: /^COMMERCETOOLS_STORE_KEYS: .* is not language:storeKey/,
      })
      assert.throws(() => parseStoreKeyPairs(raw, 'COMMERCETOOLS_STORE_KEYS'), {
        message: STORE_KEYS_HINT,
      })
    })
  }

  it('refuses a language given twice', () => {
    assert.throws(() => parseStoreKeyPairs('en-US:a,en-US:b', '--store-keys'), {
      message: /"en-US" is given twice/,
    })
  })
})

describe('shopConfigStoreKeys', () => {
  const storeKeys = { 'en-US': 'us-store', 'de-DE': 'eu-store' }

  it('reads the storeKeys of a commercetools commerce choice', () => {
    assert.deepEqual(
      shopConfigStoreKeys({
        commerce: { use: 'commercetools', options: { storeKeys } },
      }),
      storeKeys
    )
  })

  it('takes the commercetools choice of a list', () => {
    assert.deepEqual(
      shopConfigStoreKeys({
        commerce: [
          'mock',
          { use: 'other', options: { storeKeys: { 'en-US': 'x' } } },
          { use: 'commercetools', options: { storeKeys } },
        ],
      }),
      storeKeys
    )
  })

  for (const config of [
    { commerce: 'mock' },
    { commerce: 'commercetools' },
    { commerce: { use: 'commercetools' } },
    {},
    undefined,
  ]) {
    it(`reads no store keys from ${JSON.stringify(config)}`, () => {
      assert.deepEqual(shopConfigStoreKeys(config), {})
    })
  }

  for (const bad of ['en-US:us-store', ['us-store'], { 'en-US': '' }]) {
    it(`refuses storeKeys ${JSON.stringify(bad)}`, () => {
      assert.throws(
        () =>
          shopConfigStoreKeys({
            commerce: { use: 'commercetools', options: { storeKeys: bad } },
          }),
        { message: /must be \{ language: storeKey \}/ }
      )
    })
  }
})

describe('resolveStoreKeys', () => {
  const LANGUAGES = ['en-US', 'de-DE']

  it('prefers the flag, then the shop config, then the env, per language', () => {
    assert.deepEqual(
      resolveStoreKeys(
        {
          flag: 'en-US:flag-store',
          shopConfig: { 'en-US': 'config-us', 'de-DE': 'config-eu' },
          env: 'en-US:env-us,de-DE:env-eu',
        },
        LANGUAGES
      ),
      { 'en-US': 'flag-store', 'de-DE': 'config-eu' }
    )
    assert.deepEqual(
      resolveStoreKeys(
        {
          shopConfig: { 'en-US': 'config-us' },
          env: 'en-US:env-us,de-DE:env-eu',
        },
        LANGUAGES
      ),
      { 'en-US': 'config-us', 'de-DE': 'env-eu' }
    )
  })

  it('takes the shop config alone, as npm run use demo writes it', () => {
    assert.deepEqual(
      resolveStoreKeys(
        { shopConfig: { 'en-US': 'us-store', 'de-DE': 'eu-store' }, env: '' },
        LANGUAGES
      ),
      { 'en-US': 'us-store', 'de-DE': 'eu-store' }
    )
  })

  const withoutStore: Parameters<typeof resolveStoreKeys>[0][] = [
    { shopConfig: {} },
    { shopConfig: {}, env: '', flag: '' },
    { shopConfig: { 'en-US': 'us-store' } },
    { shopConfig: {}, env: 'en-US:us-store' },
  ]
  for (const sources of withoutStore) {
    it(`stops when a language has no store: ${JSON.stringify(sources)}`, () => {
      assert.throws(() => resolveStoreKeys(sources, LANGUAGES), {
        message: /No commercetools Store for .*de-DE/,
      })
      assert.throws(() => resolveStoreKeys(sources, LANGUAGES), {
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
      getObject: mock.fn(async () => ({})),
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
