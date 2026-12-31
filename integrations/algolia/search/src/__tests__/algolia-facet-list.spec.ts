import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { AlgoliaSearchService } from '../algolia-search.service'
import { buildFacetListRecord } from '../mappers/algolia-facet-list'

const label = { 'en-US': 'Brand', 'de-DE': 'Marke' }
const record = buildFacetListRecord(
  [{ name: 'brand', label: { ...label, 'pl-PL': 'Marka' }, fieldType: 'text' }],
  ['en-US', 'de-DE']
)
/** The filters that leave the record out, by Algolia's rule for `attribute:-value`. */
const hidingFilters = record.outOfAssortmentLanguages.map(
  (langKey) => `outOfAssortmentLanguages:-${langKey}`
)

type Request = { searchParams: { facetFilters: string[][] } }

describe('buildFacetListRecord', () => {
  for (const language of ['en-US', 'de-DE']) {
    it(`is the list a ${language} search reads, and hidden from its every query`, async () => {
      const searchSingleIndex = mock.fn(async (request: Request) => ({
        hits: [],
        nbHits: request.searchParams.facetFilters.length,
      }))
      const getObject = async ({ objectID }: { objectID: string }) =>
        objectID === record.objectID ? record : {}
      const client = { searchSingleIndex, getObject }
      const service = new AlgoliaSearchService(client as never, 'products')
      const filters = { brand: ['Acme'] }
      await service.searchProducts({ query: '', language, filters })
      await service.getSuggestions('a', language)

      const sent = searchSingleIndex.mock.calls.map(
        (call) => call.arguments[0].searchParams.facetFilters
      )
      assert.deepEqual(sent[0]?.at(-1), ['attr_brand:Acme'])
      // The products, the unfiltered facets, the price range and the suggestions
      assert.equal(sent.length, 4)
      for (const groups of sent) {
        assert.ok(groups.some(([f, or]) => !or && hidingFilters.includes(f!)))
      }
    })
  }

  it('keeps the labels of the synced languages only', () => {
    assert.deepEqual(record.filterableAttributes[0]?.label, label)
  })
})
