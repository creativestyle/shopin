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

    expect(fields).toEqual({
      searchKeywords_en_US: ['trousers', 'slacks'],
      searchKeywords_de_DE: ['Beinkleid'],
    })
    expect(buildSearchableAttributes(LANGUAGES)).toEqual(
      expect.arrayContaining(Object.keys(fields))
    )
  })

  it('gives a product without keywords none', () => {
    expect(mapSearchKeywordFields(undefined, LANGUAGES)).toEqual({})
    expect(mapSearchKeywordFields({}, LANGUAGES)).toEqual({})
    expect(mapSearchKeywordFields({ 'en-US': [] }, LANGUAGES)).toEqual({})
  })

  it('gives a language without keywords none, and drops blank and repeated ones', () => {
    expect(
      mapSearchKeywordFields(
        {
          'en-US': [
            { text: ' trousers ' },
            { text: 'trousers' },
            { text: ' ' },
          ],
        },
        LANGUAGES
      )
    ).toEqual({ searchKeywords_en_US: ['trousers'] })
  })

  it('leaves out languages the shop does not serve', () => {
    expect(
      mapSearchKeywordFields({ 'fr-FR': [{ text: 'pantalon' }] }, LANGUAGES)
    ).toEqual({})
  })
})

describe('buildSearchableAttributes', () => {
  it('searches the names first, then the search keywords', () => {
    expect(buildSearchableAttributes(LANGUAGES)).toEqual([
      'name_en_US',
      'name_de_DE',
      'searchKeywords_en_US',
      'searchKeywords_de_DE',
    ])
  })
})
