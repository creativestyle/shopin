import { AlgoliaSearchService } from '../algolia-search.service'
import {
  buildAlgoliaAssortmentFilter,
  outOfAssortmentLanguages,
  parseStoreKeys,
} from '../mappers/algolia-assortment'

describe('buildAlgoliaAssortmentFilter', () => {
  it('hides the products the language store does not sell, with a negative filter', () => {
    expect(buildAlgoliaAssortmentFilter('de-DE')).toEqual([
      'outOfAssortmentLanguages:-de_DE',
    ])
    expect(buildAlgoliaAssortmentFilter('en-US')).toEqual([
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
    expect(outOfAssortmentLanguages(selections, 'hidden')).toEqual(['de_DE'])
    expect(outOfAssortmentLanguages(selections, 'other')).toEqual([])
  })

  it('leaves out of an inclusion store every product it does not include', () => {
    const selections = {
      'en-US': [
        { mode: 'Individual' as const, active: true, products: { kept: {} } },
      ],
    }
    expect(outOfAssortmentLanguages(selections, 'kept')).toEqual([])
    expect(outOfAssortmentLanguages(selections, 'other')).toEqual(['en_US'])
  })

  it('lists no language without store selections', () => {
    expect(outOfAssortmentLanguages({}, 'any')).toEqual([])
  })
})

describe('parseStoreKeys', () => {
  const LANGUAGES = ['en-US', 'de-DE']

  it("reads each language's store key", () => {
    expect(
      parseStoreKeys(' en-US:us-store , de-DE:eu-store ', LANGUAGES)
    ).toEqual({ 'en-US': 'us-store', 'de-DE': 'eu-store' })
  })

  it.each(['en-US:us-store,de-DE', 'en-US:us-store,de-DE:eu:x', ':us-store'])(
    'refuses the malformed pairs in "%s"',
    (raw) => {
      expect(() => parseStoreKeys(raw, LANGUAGES)).toThrow(
        /is not language:storeKey.*COMMERCETOOLS_STORE_KEYS or pass --store-keys/
      )
    }
  )

  it('refuses a language given twice', () => {
    expect(() => parseStoreKeys('en-US:a,en-US:b,de-DE:c', LANGUAGES)).toThrow(
      /"en-US" is given twice/
    )
  })

  it.each([undefined, '', 'en-US:us-store'])(
    'refuses "%s", which leaves a language without a store',
    (raw) => {
      expect(() => parseStoreKeys(raw, LANGUAGES)).toThrow(
        /No commercetools Store for .*de-DE.*COMMERCETOOLS_STORE_KEYS or pass --store-keys/
      )
    }
  )
})

describe('AlgoliaSearchService store assortment', () => {
  function createService() {
    const searchSingleIndex = jest.fn(async () => ({
      hits: [],
      nbHits: 0,
      facets: {},
    }))
    const client = {
      searchSingleIndex,
      getSettings: jest.fn(async () => ({})),
    }
    const service = new AlgoliaSearchService(client as never, 'products')
    const sentFacetFilters = () =>
      searchSingleIndex.mock.calls.map(
        (call) =>
          (call as unknown as [{ searchParams: { facetFilters?: unknown } }])[0]
            .searchParams.facetFilters
      )
    return { service, sentFacetFilters }
  }

  it('filters every search query by the language store', async () => {
    const { service, sentFacetFilters } = createService()
    await service.searchProducts({ query: 'shirt', language: 'de-DE' })
    const sent = sentFacetFilters()
    expect(sent.length).toBeGreaterThan(0)
    for (const facetFilters of sent) {
      expect(facetFilters).toContainEqual(['outOfAssortmentLanguages:-de_DE'])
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
    expect(sent).toHaveLength(3)
    for (const facetFilters of sent) {
      expect(facetFilters).toContainEqual(['outOfAssortmentLanguages:-en_US'])
    }
  })

  it('filters suggestions by the language store', async () => {
    const { service, sentFacetFilters } = createService()
    await service.getSuggestions('shi', 'de-DE')
    expect(sentFacetFilters()).toEqual([[['outOfAssortmentLanguages:-de_DE']]])
  })
})
