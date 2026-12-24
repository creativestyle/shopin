import {
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
} from '@config/constants'

/** The term of the search page's `q` parameter, trimmed; '' when it is missing or repeated. */
export function readSearchQuery(raw: string | string[] | undefined): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

/** Why the search refuses a term, as its `searchResults.errors` key; null for a term it searches. */
export function searchQueryProblem(
  query: string
): 'queryMinLength' | 'queryMaxLength' | null {
  if (query.length < MIN_SEARCH_QUERY_LENGTH) {
    return 'queryMinLength'
  }
  return query.length > MAX_SEARCH_QUERY_LENGTH ? 'queryMaxLength' : null
}
