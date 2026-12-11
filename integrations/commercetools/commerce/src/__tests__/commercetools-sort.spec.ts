import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SORT_OPTIONS, SORT_OPTIONS_BY_LISTING } from '@config/constants'
import { buildSortExpressions } from '../helpers/product-collection-filters'

describe('commercetools buildSortExpressions', () => {
  for (const [sort, expected] of [
    [
      SORT_OPTIONS.BEST_MATCH,
      [
        { field: 'score', order: 'desc' },
        { field: 'createdAt', order: 'desc' },
      ],
    ],
    [SORT_OPTIONS.NEWEST, [{ field: 'createdAt', order: 'desc' }]],
    [
      SORT_OPTIONS.PRICE_ASC,
      [{ field: 'variants.prices.centAmount', order: 'asc' }],
    ],
    [
      SORT_OPTIONS.PRICE_DESC,
      [{ field: 'variants.prices.centAmount', order: 'desc' }],
    ],
    [
      SORT_OPTIONS.NAME_ASC,
      [{ field: 'name', language: 'de-DE', order: 'asc' }],
    ],
    [
      SORT_OPTIONS.NAME_DESC,
      [{ field: 'name', language: 'de-DE', order: 'desc' }],
    ],
  ] as const) {
    it(`sorts ${sort} by the field its label names`, () => {
      assert.deepEqual(buildSortExpressions(sort, 'de-DE'), expected)
    })
  }

  it('gives every offered sort option its own expression', () => {
    const sorts = SORT_OPTIONS_BY_LISTING.search
    const expressions = sorts.map((sort) =>
      JSON.stringify(buildSortExpressions(sort, 'en-US'))
    )
    assert.equal(new Set(expressions).size, sorts.length)
  })
})
