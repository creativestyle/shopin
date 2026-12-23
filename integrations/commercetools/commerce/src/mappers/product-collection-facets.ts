import type {
  ProductSearchFacetResult,
  ProductSearchFacetResultBucket,
  ProductSearchFacetResultBucketEntry,
} from '@commercetools/platform-sdk'
import type {
  Facet,
  FacetTerm,
  FacetDisplayType,
} from '@core/contracts/product-collection/facet'
import { getLocalizedString } from '../helpers/get-localized-string'
import {
  parseColorPair,
  isCssColor,
  stripColorSuffix,
  extractColorValue,
} from '../helpers/color-utils'
import type { FilterableAttribute } from './product-collection-filterable-attributes'

const KNOWN_SIZES = new Set([
  'XS',
  'S',
  'M',
  'L',
  'XL',
  'XXL',
  '2XL',
  '3XL',
  '4XL',
])
const SIZE_PATTERN = /^\d{1,3}$/

function inferFacetDisplayType(terms: FacetTerm[]): FacetDisplayType {
  const allColor = terms.every((t) => {
    const pair = parseColorPair(t.term)
    return pair !== null || isCssColor(t.term)
  })
  if (allColor) {
    return 'color'
  }

  const allSize = terms.every(
    (t) => KNOWN_SIZES.has(t.term.toUpperCase()) || SIZE_PATTERN.test(t.term)
  )
  if (allSize) {
    return 'size'
  }

  return 'text'
}

/** A term's label: an enum value's label in the language, else the value up to a colour code after a colon */
function termLabel(
  key: string,
  attr: FilterableAttribute,
  language: string
): string {
  const enumLabel = attr.valueLabels?.[key]
  if (typeof enumLabel === 'string') {
    return enumLabel
  }
  if (enumLabel) {
    return getLocalizedString(enumLabel, language) ?? key
  }
  return key.includes(':') ? key.slice(0, key.lastIndexOf(':')).trim() : key
}

export function mapFacetsFromResponse(
  facetResults: ProductSearchFacetResult[] | undefined,
  filterableAttributes: FilterableAttribute[],
  language: string
): Facet[] {
  if (!facetResults) {
    return []
  }

  const facets: Facet[] = []

  for (const attr of filterableAttributes) {
    const facetResult = facetResults.find(
      (f) => f.name === `${attr.name}-facet`
    ) as ProductSearchFacetResultBucket | undefined

    if (!facetResult?.buckets || facetResult.buckets.length === 0) {
      continue
    }

    const rawTerms: FacetTerm[] = facetResult.buckets.map(
      (b: ProductSearchFacetResultBucketEntry) => ({
        term: String(b.key),
        label: termLabel(String(b.key), attr, language),
        count: b.count,
      })
    )

    if (rawTerms.length === 0) {
      continue
    }

    const displayType = inferFacetDisplayType(rawTerms)

    const terms: FacetTerm[] =
      displayType === 'color'
        ? rawTerms.map((t) => ({
            ...t,
            label: stripColorSuffix(t.label),
            colorHex: extractColorValue(t.term),
          }))
        : rawTerms

    facets.push({
      name: attr.name,
      label: getLocalizedString(attr.label, language) ?? attr.name,
      displayType,
      terms,
    })
  }

  return facets
}
