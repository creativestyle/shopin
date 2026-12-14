import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { buildSearchTextQuery } from '../helpers/search-text-query'

const expressionsOf = (query: ReturnType<typeof buildSearchTextQuery>) =>
  'or' in query ? (query.or as unknown[]) : []
const holds = (expressions: unknown[], expected: unknown) =>
  expressions.some((expression) => isDeepStrictEqual(expression, expected))

describe('buildSearchTextQuery', () => {
  const expressions = expressionsOf(buildSearchTextQuery('Trou', 'en-US'))

  for (const field of ['name', 'searchKeywords']) {
    it(`matches the start of the ${field} or of a word in it, ignoring case`, () => {
      assert.ok(
        holds(expressions, {
          prefix: {
            field,
            language: 'en-US',
            value: 'trou',
            caseInsensitive: true,
          },
        })
      )
      assert.ok(
        holds(expressions, {
          wildcard: {
            field,
            language: 'en-US',
            value: '* trou*',
            caseInsensitive: true,
          },
        })
      )
    })
  }

  it('searches only the current language', () => {
    assert.equal(expressions.length, 4)
    for (const expression of expressions) {
      const [{ language }] = Object.values(expression as object) as {
        language: string
      }[]
      assert.equal(language, 'en-US')
    }
  })

  it('searches the de-DE keywords in de-DE', () => {
    assert.ok(
      holds(expressionsOf(buildSearchTextQuery('hose', 'de-DE')), {
        prefix: {
          field: 'searchKeywords',
          language: 'de-DE',
          value: 'hose',
          caseInsensitive: true,
        },
      })
    )
  })
})
