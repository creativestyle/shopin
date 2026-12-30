import { LanguageTagUtils } from '@core/i18n'
import {
  defaultSort,
  LOCALIZED_ATTR_TYPES,
  SORT_OPTIONS,
} from '@config/constants'
import type { FacetableFieldType, SortOption } from '@config/constants'
import type { AttributeMetadata } from './algolia-facets'

export interface AlgoliaFieldNames {
  langKey: string
  nameAttr: string
  keywordsAttr: string
  /** The price after product discounts, as a card shows it: what the search ranges, filters and sorts by */
  priceField: string
  discountedPriceField: string
}

export function buildAlgoliaFieldNames(language: string): AlgoliaFieldNames {
  const langKey = LanguageTagUtils.toUnderscoreKey(language)
  return {
    langKey,
    nameAttr: `name_${langKey}`,
    keywordsAttr: `searchKeywords_${langKey}`,
    priceField: `price_${langKey}_currentCentAmount`,
    discountedPriceField: `price_${langKey}_discountedCentAmount`,
  }
}

export function buildAlgoliaAttrKey(
  name: string,
  fieldType: FacetableFieldType,
  langKey: string
): string {
  return LOCALIZED_ATTR_TYPES.has(fieldType)
    ? `attr_${name}_${langKey}`
    : `attr_${name}`
}

export function buildFacetAttributeNames(
  attributeMetadata: AttributeMetadata[],
  langKey: string
): string[] {
  return attributeMetadata.map((a) =>
    buildAlgoliaAttrKey(a.name, a.fieldType, langKey)
  )
}

export function buildAlgoliaFacetFilters(
  filters: Record<string, string[]> | undefined,
  attributeMetadata: AttributeMetadata[],
  langKey: string
): string[][] {
  const facetFilters: string[][] = []
  if (!filters) {
    return facetFilters
  }

  for (const [attrName, values] of Object.entries(filters)) {
    if (values.length === 0) {
      continue
    }
    const meta = attributeMetadata.find((a) => a.name === attrName)
    if (!meta) {
      continue
    }
    const algoliaKey = buildAlgoliaAttrKey(attrName, meta.fieldType, langKey)
    facetFilters.push(values.map((v) => `${algoliaKey}:${v}`))
  }

  return facetFilters
}

export function buildAlgoliaNumericFilters(
  priceField: string,
  discountedPriceField: string,
  priceMin?: number,
  priceMax?: number,
  saleOnly?: boolean
): string[] {
  const numericFilters: string[] = []
  if (priceMin !== undefined) {
    numericFilters.push(`${priceField} >= ${priceMin}`)
  }
  if (priceMax !== undefined) {
    numericFilters.push(`${priceField} <= ${priceMax}`)
  }
  if (saleOnly) {
    numericFilters.push(`${discountedPriceField} > 0`)
  }
  return numericFilters
}

/**
 * Algolia uses virtual-replica indices for sorting.
 * Returns the replica index name for the given sort option; the sync script
 * creates a replica for each name this returns.
 */
export function resolveAlgoliaSortIndex(
  primaryIndex: string,
  sort: SortOption = defaultSort('search'),
  language: string
): string {
  const langKey = LanguageTagUtils.toUnderscoreKey(language)

  switch (sort) {
    case SORT_OPTIONS.BEST_MATCH:
      return primaryIndex
    case SORT_OPTIONS.PRICE_ASC:
      return `${primaryIndex}_price_${langKey}_asc`
    case SORT_OPTIONS.PRICE_DESC:
      return `${primaryIndex}_price_${langKey}_desc`
    case SORT_OPTIONS.NAME_ASC:
      return `${primaryIndex}_name_${langKey}_asc`
    case SORT_OPTIONS.NAME_DESC:
      return `${primaryIndex}_name_${langKey}_desc`
    case SORT_OPTIONS.NEWEST:
      return `${primaryIndex}_newest`
    default: {
      // A new sort option fails to compile here until Algolia sorts by it
      const unsupported: never = sort
      throw new Error(`Unsupported sort option: ${String(unsupported)}`)
    }
  }
}

/** The ranking of each sort's replica; best match ranks on the primary index and needs none. */
const SORT_RANKING: Record<
  Exclude<SortOption, typeof SORT_OPTIONS.BEST_MATCH>,
  (fields: AlgoliaFieldNames) => string
> = {
  [SORT_OPTIONS.PRICE_ASC]: ({ priceField }) => `asc(${priceField})`,
  [SORT_OPTIONS.PRICE_DESC]: ({ priceField }) => `desc(${priceField})`,
  [SORT_OPTIONS.NAME_ASC]: ({ nameAttr }) => `asc(${nameAttr})`,
  [SORT_OPTIONS.NAME_DESC]: ({ nameAttr }) => `desc(${nameAttr})`,
  [SORT_OPTIONS.NEWEST]: () => 'desc(createdAt)',
}

/** The virtual replicas the sync script creates: one per index name resolveAlgoliaSortIndex can return, but the primary. */
export function buildAlgoliaSortReplicas(
  primaryIndex: string,
  languages: readonly string[]
): Array<{ indexName: string; ranking: string[] }> {
  const replicas = new Map<string, string>()
  for (const language of languages) {
    for (const sort of Object.keys(SORT_RANKING) as Array<
      keyof typeof SORT_RANKING
    >) {
      replicas.set(
        resolveAlgoliaSortIndex(primaryIndex, sort, language),
        SORT_RANKING[sort](buildAlgoliaFieldNames(language))
      )
    }
  }
  return [...replicas].map(([indexName, ranking]) => ({
    indexName,
    ranking: [ranking],
  }))
}
