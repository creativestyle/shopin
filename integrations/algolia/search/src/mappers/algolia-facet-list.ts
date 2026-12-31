import { LanguageTagUtils } from '@core/i18n'
import type { AttributeMetadata } from './algolia-facets'
import { OUT_OF_ASSORTMENT_ATTR } from './algolia-assortment'

/** The index's one record that is no product: the facets on offer, read with the `search` permission alone. */
export const FACET_LIST_ID = 'facet-list'

/** The record the sync adds: out of every language's assortment, so the filter each query carries hides it. */
export function buildFacetListRecord(
  attributes: AttributeMetadata[],
  languages: readonly string[]
) {
  return {
    objectID: FACET_LIST_ID,
    [OUT_OF_ASSORTMENT_ATTR]: languages.map((language) =>
      LanguageTagUtils.toUnderscoreKey(language)
    ),
    // Only the synced languages' labels: Algolia limits a record's size
    filterableAttributes: attributes.map(({ name, label, fieldType }) => ({
      name,
      label: Object.fromEntries(
        Object.entries(label).filter(([language]) =>
          languages.includes(language)
        )
      ),
      fieldType,
    })),
  }
}
