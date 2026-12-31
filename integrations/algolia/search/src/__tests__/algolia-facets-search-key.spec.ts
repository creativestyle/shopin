import { beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { AlgoliaSearchService } from '../algolia-search.service'

type Request = { searchParams: { facets: string[]; facetFilters: string[][] } }

const refusal = (status: number) =>
  Object.assign(new Error('refused'), { name: 'ApiError', status })

const label = { 'en-US': 'Material', 'de-DE': 'Stoff' }
/** The record the index sync writes. */
const FACET_LIST = {
  filterableAttributes: [{ name: 'material', label, fieldType: 'ltext' }],
}
const COUNTS = {
  attr_material_en_US: { Cotton: 2 },
  attr_material_de_DE: { Baumwolle: 2 },
}

const getObject = mock.fn(async () => FACET_LIST)
/** Counts the facets asked for, as Algolia does. */
const searchSingleIndex = mock.fn(async ({ searchParams }: Request) => ({
  hits: [],
  nbHits: 3,
  facets: Object.fromEntries(
    Object.entries(COUNTS).filter(([name]) =>
      searchParams.facets.includes(name)
    )
  ),
}))

/** A service whose key may only search: Algolia refuses it the index settings. */
const newService = () => {
  const getSettings = () => Promise.reject(refusal(403))
  const client = { getObject, searchSingleIndex, getSettings }
  return new AlgoliaSearchService(client as never, 'products')
}

beforeEach(() => searchSingleIndex.mock.resetCalls())

describe('AlgoliaSearchService with a key that may only search', () => {
  for (const [language, name, term] of [
    ['en-US', 'Material', 'Cotton'],
    ['de-DE', 'Stoff', 'Baumwolle'],
  ] as const) {
    it(`returns the attribute facets with their ${language} labels`, async () => {
      const search = { query: 'shirt', language }
      const { facets } = await newService().searchProducts(search)

      assert.deepEqual(
        facets?.map((facet) => [facet.label, facet.terms[0]?.term]),
        [[name, term]]
      )
    })
  }

  it('filters the products by an attribute, and ignores one that is not offered', async () => {
    await newService().searchProducts({
      query: 'shirt',
      language: 'de-DE',
      filters: { material: ['Wolle', 'Baumwolle'], unknown: ['x'] },
    })

    // The first query is the one for the products
    const [products] = searchSingleIndex.mock.calls
    assert.deepEqual(products?.arguments[0].searchParams.facetFilters, [
      ['outOfAssortmentLanguages:-de_DE'],
      ['attr_material_de_DE:Wolle', 'attr_material_de_DE:Baumwolle'],
    ])
  })

  for (const [status, hint] of [
    [404, /npm run sync -w @integrations\/algolia-search/],
    [403, /could not be read/],
  ] as const) {
    it(`answers without attribute facets when the facet list read gets a ${status}, warns once and reads again after 5 minutes`, async (t) => {
      t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
      const warn = t.mock.method(Logger.prototype, 'warn', () => {})
      const error = refusal(status)
      getObject.mock.mockImplementationOnce(() => Promise.reject(error))
      const service = newService()
      const query = { query: 'shirt', language: 'en-US' }
      const search = () => service.searchProducts(query)

      for (const { total, facets } of [await search(), await search()]) {
        assert.deepEqual([total, facets], [3, []])
      }
      assert.equal(warn.mock.callCount(), 1)
      const [details, message] = warn.mock.calls[0]!.arguments as unknown[]
      assert.deepEqual(details, { err: error })
      assert.match(String(message), hint)

      t.mock.timers.tick(5 * 60 * 1000)
      assert.equal((await search()).facets?.length, 1)
    })
  }
})
