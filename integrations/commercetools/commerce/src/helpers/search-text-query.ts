import type { _SearchQuery } from '@commercetools/platform-sdk'

/** What a shopper's search text matches: the name and the merchant's search keywords. */
export const SEARCH_TEXT_FIELDS = ['name', 'searchKeywords'] as const

/** Products with a name or search keyword word starting with `text`, in `language` only. */
export function buildSearchTextQuery(
  text: string,
  language: string
): _SearchQuery {
  const value = text.toLowerCase()
  return {
    or: SEARCH_TEXT_FIELDS.flatMap((field) => [
      { prefix: { field, language, value, caseInsensitive: true } },
      {
        wildcard: {
          field,
          language,
          value: `* ${value}*`,
          caseInsensitive: true,
        },
      },
    ]),
  }
}
