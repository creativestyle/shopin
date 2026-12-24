import type {
  SearchSorting,
  SearchSortOrder,
} from '@commercetools/platform-sdk'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'
import { SORT_OPTIONS, type SortOption } from '@config/constants'
import type { FilterableAttribute } from '../mappers/product-collection'
import type { PriceSelection } from '../config/stores'
import { UNITS_SOLD } from '../sales/count-units'
import { onSaleIn, priceScope, SHOWN_AMOUNT } from './price-scope'

export function buildQueryFilters(
  categoryId: string,
  prices: PriceSelection,
  saleOnly: boolean = false
): object[] {
  const filters: object[] = [
    { exact: { field: 'categoriesSubTree', value: categoryId } },
  ]
  if (saleOnly) {
    filters.push(onSaleIn(prices))
  }
  return filters
}

export function buildAttributeFilters(
  filters: Filters | undefined,
  language: string,
  filterableAttributes: FilterableAttribute[]
): object[] {
  const attributeFilters: object[] = []

  if (!filters) {
    return attributeFilters
  }

  for (const [attrName, values] of Object.entries(filters)) {
    if (!values || values.length === 0) {
      continue
    }

    const attr = filterableAttributes.find((a) => a.name === attrName)
    if (!attr) {
      continue
    }

    const isEnum = attr.fieldType === 'enum' || attr.fieldType === 'lenum'
    // lenum is also queried via .key, so isLocalizedText only applies to ltext
    const isLocalizedText = attr.fieldType === 'ltext'

    // enum/lenum must be queried via the .key subfield
    const field = isEnum
      ? `variants.attributes.${attrName}.key`
      : `variants.attributes.${attrName}`

    // Multiple values for same attribute are ORed
    const valueFilters = values.map((value) => {
      if (isEnum) {
        return { exact: { field, value } }
      }
      if (isLocalizedText) {
        return { exact: { field, value, fieldType: attr.fieldType, language } }
      }
      return { exact: { field, value, fieldType: attr.fieldType } }
    })

    if (valueFilters.length === 1) {
      attributeFilters.push(valueFilters[0])
    } else {
      attributeFilters.push({ or: valueFilters })
    }
  }

  return attributeFilters
}

export function buildPostFilters(
  filters: Filters | undefined,
  language: string,
  filterableAttributes: FilterableAttribute[],
  prices: PriceSelection,
  priceMin?: number,
  priceMax?: number
): object[] {
  const postFilters: object[] = []

  postFilters.push(
    ...buildAttributeFilters(filters, language, filterableAttributes)
  )

  if (priceMin !== undefined || priceMax !== undefined) {
    postFilters.push({
      and: [
        ...priceScope(prices),
        {
          range: {
            field: SHOWN_AMOUNT,
            ...(priceMin !== undefined && { gte: priceMin }),
            ...(priceMax !== undefined && { lte: priceMax }),
          },
        },
      ],
    })
  }

  return postFilters
}

export function buildFacets(
  language: string,
  filterableAttributes: FilterableAttribute[],
  prices: PriceSelection
): object[] {
  const facets: object[] = filterableAttributes.map((attr) => {
    const isEnum = attr.fieldType === 'enum' || attr.fieldType === 'lenum'

    // enum/lenum must be faceted via the .key subfield (plain text, no fieldType/language needed)
    if (isEnum) {
      return {
        distinct: {
          name: `${attr.name}-facet`,
          field: `variants.attributes.${attr.name}.key`,
          level: 'variants' as const,
        },
      }
    }

    return {
      distinct: {
        name: `${attr.name}-facet`,
        field: `variants.attributes.${attr.name}`,
        level: 'variants' as const,
        fieldType: attr.fieldType,
        ...(attr.fieldType === 'ltext' ? { language } : {}),
      },
    }
  })

  // The lowest and highest amount the prices in scope show
  facets.push({
    stats: {
      name: 'price-facet',
      field: SHOWN_AMOUNT,
      filter: { and: priceScope(prices) },
    },
  })

  return facets
}

export function buildSortExpressions(
  sort: SortOption,
  language: string,
  prices: PriceSelection
): SearchSorting[] {
  const asc: SearchSortOrder = 'asc'
  const desc: SearchSortOrder = 'desc'
  // Products without a price in scope come last; newest keeps their order across pages
  const byPrice = (order: SearchSortOrder): SearchSorting[] => [
    {
      field: SHOWN_AMOUNT,
      order,
      filter: { and: priceScope(prices) },
    },
    { field: 'createdAt', order: desc },
  ]

  switch (sort) {
    case SORT_OPTIONS.BEST_MATCH:
      // Equal scores are common (the query is name wildcards): newest breaks ties so pages don't repeat or skip
      return [
        { field: 'score', order: desc },
        { field: 'createdAt', order: desc },
      ]
    case SORT_OPTIONS.PRICE_ASC:
      return byPrice(asc)
    case SORT_OPTIONS.PRICE_DESC:
      return byPrice(desc)
    case SORT_OPTIONS.NAME_ASC:
      return [{ field: 'name', language, order: asc }]
    case SORT_OPTIONS.NAME_DESC:
      return [{ field: 'name', language, order: desc }]
    case SORT_OPTIONS.BEST_SELLING:
      // Products without a sale have no count and come last. Max: a variant newer than the count has none yet
      return [
        {
          field: `variants.attributes.${UNITS_SOLD}`,
          fieldType: 'number',
          order: desc,
          mode: 'max',
        },
        { field: 'createdAt', order: desc },
        // Distinct on every product, so equal counts keep their order across pages
        { field: 'id', order: asc },
      ]
    case SORT_OPTIONS.NEWEST:
      return [{ field: 'createdAt', order: desc }]
    default: {
      // A new sort option fails to compile here until commercetools sorts by it
      const unsupported: never = sort
      throw new Error(`Unsupported sort option: ${String(unsupported)}`)
    }
  }
}
