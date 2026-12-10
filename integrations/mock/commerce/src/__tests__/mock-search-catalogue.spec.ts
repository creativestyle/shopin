import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  SEARCH_CATALOGUE,
  findSearchCatalogueProducts,
  getSearchCatalogueName,
} from '../generators/shopin-search-catalogue'

const slugs = (query: string, language: string) =>
  findSearchCatalogueProducts(query, language).map(({ slug }) => slug)

const PANTS = ['e2e-slim-fit-pants', 'e2e-cargo-pants']

describe('mock search catalogue', () => {
  for (const [language, name, keyword] of [
    ['en-US', 'pants', 'trousers'],
    ['en-US', 'pants', 'slacks'],
    ['de-DE', 'hose', 'beinkleid'],
    ['de-DE', 'Hose', 'BUXE'],
  ] as const) {
    it(`in ${language} finds the same products in the same order for "${name}" and its keyword "${keyword}"`, () => {
      assert.deepEqual(slugs(name, language), PANTS)
      assert.deepEqual(slugs(keyword, language), PANTS)
    })
  }

  it('finds a product by the start of a keyword, as shoppers type', () => {
    assert.deepEqual(slugs('trou', 'en-US'), PANTS)
    assert.deepEqual(slugs(' jump ', 'en-US'), ['e2e-merino-sweater'])
  })

  it('finds a product by a word of its name in that language', () => {
    assert.deepEqual(slugs('fit', 'en-US'), ['e2e-slim-fit-pants'])
    assert.deepEqual(slugs('pulli', 'de-DE'), ['e2e-merino-sweater'])
  })

  for (const [query, language] of [
    ['trousers', 'de-DE'],
    ['jumper', 'de-DE'],
    ['beinkleid', 'en-US'],
    ['strickpullover', 'en-US'],
  ] as const) {
    it(`does not find "${query}", a keyword of another language, in ${language}`, () => {
      assert.deepEqual(slugs(query, language), [])
    })
  }

  for (const query of ['jeans', 'ousers', 'ants', '', '   ']) {
    it(`finds nothing for "${query}", neither a keyword nor in a name`, () => {
      assert.deepEqual(slugs(query, 'en-US'), [])
    })
  }

  for (const [query, language] of [
    ['shi', 'en-US'],
    ['shirt', 'en-US'],
    ['hem', 'de-DE'],
    ['hemd', 'de-DE'],
  ] as const) {
    it(`leaves "${query}" in ${language}, which the search journeys use, to the generated results`, () => {
      assert.deepEqual(slugs(query, language), [])
    })
  }

  it('keeps each language its own keywords', () => {
    for (const { text } of SEARCH_CATALOGUE) {
      const en = text['en-US'].searchKeywords.map((k) => k.toLowerCase())
      const de = text['de-DE'].searchKeywords.map((k) => k.toLowerCase())
      assert.deepEqual(
        en.filter((k) => de.includes(k)),
        []
      )
    }
  })

  it('gives the product page the name the search shows', () => {
    assert.equal(
      getSearchCatalogueName('e2e-cargo-pants', 'de-DE'),
      'Cargo Hose'
    )
    assert.equal(getSearchCatalogueName('pizzza-oven', 'en-US'), undefined)
  })
})
