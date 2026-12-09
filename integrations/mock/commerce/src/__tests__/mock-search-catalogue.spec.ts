import {
  SEARCH_CATALOGUE,
  findSearchCatalogueProducts,
  getSearchCatalogueName,
} from '../generators/shopin-search-catalogue'

const slugs = (query: string, language: string) =>
  findSearchCatalogueProducts(query, language).map(({ slug }) => slug)

const PANTS = ['e2e-slim-fit-pants', 'e2e-cargo-pants']

describe('mock search catalogue', () => {
  it.each([
    ['en-US', 'pants', 'trousers'],
    ['en-US', 'pants', 'slacks'],
    ['de-DE', 'hose', 'beinkleid'],
    ['de-DE', 'Hose', 'BUXE'],
  ])(
    'in %s finds the same products in the same order for "%s" and its keyword "%s"',
    (language, name, keyword) => {
      expect(slugs(name, language)).toEqual(PANTS)
      expect(slugs(keyword, language)).toEqual(PANTS)
    }
  )

  it('finds a product by the start of a keyword, as shoppers type', () => {
    expect(slugs('trou', 'en-US')).toEqual(PANTS)
    expect(slugs(' jump ', 'en-US')).toEqual(['e2e-merino-sweater'])
  })

  it('finds a product by a word of its name in that language', () => {
    expect(slugs('fit', 'en-US')).toEqual(['e2e-slim-fit-pants'])
    expect(slugs('pulli', 'de-DE')).toEqual(['e2e-merino-sweater'])
  })

  it.each([
    ['trousers', 'de-DE'],
    ['jumper', 'de-DE'],
    ['beinkleid', 'en-US'],
    ['strickpullover', 'en-US'],
  ])(
    'does not find "%s", a keyword of another language, in %s',
    (query, language) => {
      expect(slugs(query, language)).toEqual([])
    }
  )

  it.each(['jeans', 'ousers', 'ants', '', '   '])(
    'finds nothing for "%s", neither a keyword nor in a name',
    (query) => {
      expect(slugs(query, 'en-US')).toEqual([])
    }
  )

  it.each([
    ['shi', 'en-US'],
    ['shirt', 'en-US'],
    ['hem', 'de-DE'],
    ['hemd', 'de-DE'],
  ])(
    'leaves "%s" in %s, which the search journeys use, to the generated results',
    (query, language) => {
      expect(slugs(query, language)).toEqual([])
    }
  )

  it('keeps each language its own keywords', () => {
    for (const { text } of SEARCH_CATALOGUE) {
      const en = text['en-US'].searchKeywords.map((k) => k.toLowerCase())
      const de = text['de-DE'].searchKeywords.map((k) => k.toLowerCase())
      expect(en.filter((k) => de.includes(k))).toEqual([])
    }
  })

  it('gives the product page the name the search shows', () => {
    expect(getSearchCatalogueName('e2e-cargo-pants', 'de-DE')).toBe(
      'Cargo Hose'
    )
    expect(getSearchCatalogueName('pizzza-oven', 'en-US')).toBeUndefined()
  })
})
