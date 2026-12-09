import { SORT_OPTIONS, VALID_SORT_OPTIONS } from '@config/constants'
import { buildSortExpressions } from '../helpers/product-collection-filters'

describe('commercetools buildSortExpressions', () => {
  it.each([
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
  ])('sorts %s by the field its label names', (sort, expected) => {
    expect(buildSortExpressions(sort, 'de-DE')).toEqual(expected)
  })

  it('gives every offered sort option its own expression', () => {
    const expressions = VALID_SORT_OPTIONS.map((sort) =>
      JSON.stringify(buildSortExpressions(sort, 'en-US'))
    )
    expect(new Set(expressions).size).toBe(VALID_SORT_OPTIONS.length)
  })
})
