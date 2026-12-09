import { buildAlgoliaFieldNames } from './algolia-query-utils'

/** A product's search keywords per language, as the commerce platform holds them. */
export type SearchKeywordsByLanguage = Readonly<
  Record<string, readonly { readonly text: string }[] | undefined>
>

/** The record fields with a product's search keywords per language; none for a language without any. */
export function mapSearchKeywordFields(
  searchKeywords: SearchKeywordsByLanguage | undefined,
  languages: readonly string[]
): Record<string, string[]> {
  const fields: Record<string, string[]> = {}
  for (const language of languages) {
    const texts = new Set(
      (searchKeywords?.[language] ?? [])
        .map(({ text }) => text.trim())
        .filter(Boolean)
    )
    if (texts.size > 0) {
      fields[buildAlgoliaFieldNames(language).keywordsAttr] = [...texts]
    }
  }
  return fields
}

/** The index's searchable attributes: the names, then the search keywords (a name match ranks first). */
export function buildSearchableAttributes(
  languages: readonly string[]
): string[] {
  const fields = languages.map(buildAlgoliaFieldNames)
  return [
    ...fields.map(({ nameAttr }) => nameAttr),
    ...fields.map(({ keywordsAttr }) => keywordsAttr),
  ]
}
