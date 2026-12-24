import type {
  AttributeType,
  LocalizedString,
  ProductType,
} from '@commercetools/platform-sdk'
import { FACETABLE_TYPES, EXCLUDED_ATTR_NAMES } from '@config/constants'
import type { FacetableFieldType } from '@config/constants'

export interface FilterableAttribute {
  name: string
  label: LocalizedString
  fieldType: FacetableFieldType
  /** An enum's value labels by key, the facet terms: one for every language (enum) or per language (lenum) */
  valueLabels?: Record<string, string | LocalizedString>
}

function enumValueLabels(
  type: AttributeType
): FilterableAttribute['valueLabels'] {
  if (type.name !== 'enum' && type.name !== 'lenum') {
    return undefined
  }
  return Object.fromEntries(type.values.map(({ key, label }) => [key, label]))
}

export function mapFilterableAttributes(
  productTypes: ProductType[]
): FilterableAttribute[] {
  const seen = new Map<string, FilterableAttribute>()
  for (const pt of productTypes) {
    for (const attr of pt.attributes ?? []) {
      const known = seen.get(attr.name)
      if (known) {
        // Product types share an enum attribute's type, not always all of its values
        if (known.valueLabels) {
          known.valueLabels = {
            ...enumValueLabels(attr.type),
            ...known.valueLabels,
          }
        }
        continue
      }
      if (!attr.isSearchable) {
        continue
      }
      const typeName = attr.type.name
      if (!(FACETABLE_TYPES as Set<string>).has(typeName)) {
        continue
      }
      if (EXCLUDED_ATTR_NAMES.has(attr.name)) {
        continue
      }
      const valueLabels = enumValueLabels(attr.type)
      seen.set(attr.name, {
        name: attr.name,
        label: attr.label,
        fieldType: typeName as FilterableAttribute['fieldType'],
        ...(valueLabels && { valueLabels }),
      })
    }
  }
  return Array.from(seen.values())
}
