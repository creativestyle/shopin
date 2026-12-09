import { buildSearchTextQuery } from '../helpers/search-text-query'

describe('buildSearchTextQuery', () => {
  const query = buildSearchTextQuery('Trou', 'en-US')
  const expressions = 'or' in query ? query.or : []

  it.each(['name', 'searchKeywords'])(
    'matches the start of the %s or of a word in it, ignoring case',
    (field) => {
      expect(expressions).toContainEqual({
        prefix: {
          field,
          language: 'en-US',
          value: 'trou',
          caseInsensitive: true,
        },
      })
      expect(expressions).toContainEqual({
        wildcard: {
          field,
          language: 'en-US',
          value: '* trou*',
          caseInsensitive: true,
        },
      })
    }
  )

  it('searches only the current language', () => {
    expect(expressions).toHaveLength(4)
    for (const expression of expressions) {
      const [{ language }] = Object.values(expression) as { language: string }[]
      expect(language).toBe('en-US')
    }
  })

  it('searches the de-DE keywords in de-DE', () => {
    expect(buildSearchTextQuery('hose', 'de-DE')).toMatchObject({
      or: expect.arrayContaining([
        {
          prefix: {
            field: 'searchKeywords',
            language: 'de-DE',
            value: 'hose',
            caseInsensitive: true,
          },
        },
      ]),
    })
  })
})
