import { LOCALIZED_ATTR_TYPES } from '@config/constants'
import type { FacetableFieldType } from '@config/constants'
import {
  buildAlgoliaAttrKey,
  buildAlgoliaFieldNames,
} from './algolia-query-utils'

/** A variant attribute as the commerce platform holds it: only what the index reads. */
interface PlatformAttribute {
  name: string
  value: unknown
}

interface PlatformVariant {
  attributes?: PlatformAttribute[]
}

/** A filterable attribute: its name and type. */
interface FilterableAttribute {
  name: string
  fieldType: FacetableFieldType
}

type Localized = Record<string, string | undefined>

/** What the index holds of one attribute value in `language`: an enum value's label, as category pages show it, never its key. */
function indexedValue(
  value: unknown,
  fieldType: FacetableFieldType,
  language: string
): string | undefined {
  switch (fieldType) {
    case 'enum': {
      const { key, label } = value as { key?: string; label?: string }
      return label || key
    }
    case 'lenum':
      return (value as { label?: Localized }).label?.[language]
    case 'ltext':
      return (value as Localized)[language]
    default:
      return String(value)
  }
}

/** The record fields of a product's filterable attributes, one per attribute (per language where its values are localized), each listing the values its variants have. */
export function mapAttributeFields(
  variants: PlatformVariant[],
  filterableAttributes: FilterableAttribute[],
  languages: readonly string[]
): Record<string, string[]> {
  const fields: Record<string, string[]> = {}
  for (const attr of filterableAttributes) {
    const localized = LOCALIZED_ATTR_TYPES.has(attr.fieldType)
    // A value the same in every language goes into one field, read in the first language
    for (const language of localized ? languages : languages.slice(0, 1)) {
      const values = new Set<string>()
      for (const variant of variants) {
        const found = variant.attributes?.find((a) => a.name === attr.name)
        const value =
          found?.value == null
            ? undefined
            : indexedValue(found.value, attr.fieldType, language)
        if (value) {
          values.add(value)
        }
      }
      if (values.size > 0) {
        const { langKey } = buildAlgoliaFieldNames(language)
        fields[buildAlgoliaAttrKey(attr.name, attr.fieldType, langKey)] = [
          ...values,
        ]
      }
    }
  }
  return fields
}
