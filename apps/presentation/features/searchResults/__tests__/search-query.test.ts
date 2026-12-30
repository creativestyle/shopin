/**
 * @jest-environment node
 */
import {
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
} from '@config/constants'
import { ProductSearchQuerySchema } from '@core/contracts/product-search/product-search'
import { searchQueryProblem } from '../search-query'

describe('searchQueryProblem', () => {
  it.each([
    [0, 'queryMinLength'],
    [MIN_SEARCH_QUERY_LENGTH - 1, 'queryMinLength'],
    [MIN_SEARCH_QUERY_LENGTH, null],
    [MAX_SEARCH_QUERY_LENGTH, null],
    [MAX_SEARCH_QUERY_LENGTH + 1, 'queryMaxLength'],
  ])('reads a term of %i characters as %s', (length, problem) => {
    expect(searchQueryProblem('a'.repeat(length))).toBe(problem)
  })

  it.each([
    MIN_SEARCH_QUERY_LENGTH - 1,
    MIN_SEARCH_QUERY_LENGTH,
    MAX_SEARCH_QUERY_LENGTH,
    MAX_SEARCH_QUERY_LENGTH + 1,
  ])('refuses a term of %i characters exactly when the BFF would', (length) => {
    const term = 'a'.repeat(length)
    expect(searchQueryProblem(term) === null).toBe(
      ProductSearchQuerySchema.safeParse(term).success
    )
  })
})
