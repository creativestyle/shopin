import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSearchableAttributes,
  mapSearchKeywordFields,
} from '../mappers/algolia-search-keywords'

const LANGUAGES = ['en-US', 'de-DE']

describe('mapSearchKeywordFields', () => {
  it("maps a product's search keywords per language into the field the index searches", () => {
    const fields = mapSearchKeywordFields(
      {
        'en-US': [{ text: 'trousers' }, { text: 'slacks' }],
        'de-DE': [{ text: 'Beinkleid' }],
      },
      LANGUAGES
    )

    assert.deepEqual(fields, {
      searchKeywords_en_US: ['trousers', 'slacks'],
      searchKeywords_de_DE: ['Beinkleid'],
    })
    const searchable = buildSearchableAttributes(LANGUAGES)
    for (const field of Object.keys(fields)) {
      assert.ok(searchable.includes(field), field)
    }
  })

  it('gives a product without keywords none', () => {
    assert.deepEqual(mapSearchKeywordFields(undefined, LANGUAGES), {})
    assert.deepEqual(mapSearchKeywordFields({}, LANGUAGES), {})
    assert.deepEqual(mapSearchKeywordFields({ 'en-US': [] }, LANGUAGES), {})
  })

  it('gives a language without keywords none, and drops blank and repeated ones', () => {
    assert.deepEqual(
      mapSearchKeywordFields(
        {
          'en-US': [
            { text: ' trousers ' },
            { text: 'trousers' },
            { text: ' ' },
          ],
        },
        LANGUAGES
      ),
      { searchKeywords_en_US: ['trousers'] }
    )
  })

  it('leaves out languages the shop does not serve', () => {
    assert.deepEqual(
      mapSearchKeywordFields({ 'fr-FR': [{ text: 'pantalon' }] }, LANGUAGES),
      {}
    )
  })
})

describe('buildSearchableAttributes', () => {
  it('searches the names first, then the search keywords', () => {
    assert.deepEqual(buildSearchableAttributes(LANGUAGES), [
      'name_en_US',
      'name_de_DE',
      'searchKeywords_en_US',
      'searchKeywords_de_DE',
    ])
  })
})
