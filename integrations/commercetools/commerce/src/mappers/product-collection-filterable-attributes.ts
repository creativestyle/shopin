import type { LocalizedString, ProductType } from '@commercetools/platform-sdk'
import { FACETABLE_TYPES, EXCLUDED_ATTR_NAMES } from '@config/constants'
import type { FacetableFieldType } from '@config/constants'

export interface FilterableAttribute {
  name: string
  label: LocalizedString
  fieldType: FacetableFieldType
}

export function mapFilterableAttributes(
  productTypes: ProductType[]
): FilterableAttribute[] {
  const seen = new Map<string, FilterableAttribute>()
  for (const pt of productTypes) {
    for (const attr of pt.attributes ?? []) {
      if (seen.has(attr.name)) {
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
      seen.set(attr.name, {
        name: attr.name,
        label: attr.label,
        fieldType: typeName as FilterableAttribute['fieldType'],
      })
    }
  }
  return Array.from(seen.values())
}

/** Searchable attributes Product Search indexes per product and per variant: docs.commercetools.com/api/limits */
export const MAX_INDEXED_ATTRIBUTES = 50

/** The levels on which a product type marks more attributes searchable than Product Search indexes. */
export function attributesOverIndexLimit(productTypes: ProductType[]) {
  return productTypes.flatMap(({ id, key, attributes = [] }) => {
    const searchable = attributes.filter((attr) => attr.isSearchable)
    // Without a level commercetools means Variant
    const product = searchable.filter((a) => a.level === 'Product').length
    return [
      { level: 'product', count: product },
      { level: 'variant', count: searchable.length - product },
    ]
      .filter(({ count }) => count > MAX_INDEXED_ATTRIBUTES)
      .map((over) => ({ productType: key ?? id, ...over }))
  })
}
