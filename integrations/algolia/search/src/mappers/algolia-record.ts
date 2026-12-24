import type {
  Attribute,
  CategoryReference,
  Image,
  LocalizedString,
  Price,
  ProductProjection,
  ProductVariant,
} from '@commercetools/platform-sdk'
import { LOCALIZED_ATTR_TYPES } from '@config/constants'
import type { FacetableFieldType } from '@config/constants'
import type { StoreProductSelection } from '@core/contracts/product/store-assortment'
import {
  OUT_OF_ASSORTMENT_ATTR,
  outOfAssortmentLanguages,
} from './algolia-assortment'
import { mapPriceFields } from './algolia-price'
import { buildAlgoliaFieldNames } from './algolia-query-utils'
import { mapSearchKeywordFields } from './algolia-search-keywords'

export const LANGUAGES = ['en-US', 'de-DE'] as const

export interface FilterableAttribute {
  name: string
  label: LocalizedString
  fieldType: FacetableFieldType
}

function extractVariantAttributes(
  variants: ProductVariant[],
  filterableAttributes: FilterableAttribute[]
): Record<string, unknown> {
  const result: Record<string, unknown> = {}

  for (const attr of filterableAttributes) {
    const isEnum = attr.fieldType === 'enum' || attr.fieldType === 'lenum'
    const isLocalizedText = LOCALIZED_ATTR_TYPES.has(attr.fieldType)
    const isLocalizedEnum = attr.fieldType === 'lenum'

    if (isLocalizedText) {
      for (const lang of LANGUAGES) {
        const { langKey } = buildAlgoliaFieldNames(lang)
        const values = new Set<string>()
        for (const variant of variants) {
          const found: Attribute | undefined = variant.attributes?.find(
            (a: Attribute) => a.name === attr.name
          )
          if (found?.value == null) {
            continue
          }
          const localized = isLocalizedEnum
            ? (found.value as { label: LocalizedString }).label
            : (found.value as LocalizedString)
          const langVal = localized?.[lang]
          if (langVal) {
            values.add(String(langVal))
          }
        }
        if (values.size > 0) {
          result[`attr_${attr.name}_${langKey}`] = Array.from(values)
        }
      }
    } else {
      const values = new Set<string>()
      for (const variant of variants) {
        const found: Attribute | undefined = variant.attributes?.find(
          (a: Attribute) => a.name === attr.name
        )
        if (found?.value == null) {
          continue
        }

        if (isEnum) {
          const enumValue = found.value as { key?: string }
          if (enumValue.key) {
            values.add(String(enumValue.key))
          }
        } else {
          values.add(String(found.value))
        }
      }
      if (values.size > 0) {
        result[`attr_${attr.name}`] = Array.from(values)
      }
    }
  }

  return result
}

// ---- mapping ----
export function mapToAlgoliaRecord(
  product: ProductProjection,
  filterableAttributes: FilterableAttribute[],
  selectionsByLanguage: Record<string, StoreProductSelection[]>
): Record<string, unknown> {
  const masterVariant: ProductVariant = product.masterVariant
  const allVariants: ProductVariant[] = [
    masterVariant,
    ...(product.variants ?? []),
  ]
  const image: Image | undefined = masterVariant.images?.[0]
  const variantCount = allVariants.length

  const record: Record<string, unknown> = {
    objectID: product.id,
    slug: product.slug,
    variantId: String(masterVariant.id ?? 1),
    variantCount,
    imageUrl: image?.url || '/images/product-image.png',
    imageAlt: image?.label || 'Product image',
    createdAt: product.createdAt
      ? new Date(product.createdAt).getTime()
      : undefined,
  }

  for (const lang of LANGUAGES) {
    const { nameAttr, langKey } = buildAlgoliaFieldNames(lang)
    const name = product.name[lang]
    if (name) {
      record[nameAttr] = name
    }
    const desc = product.description?.[lang]
    if (desc) {
      record[`description_${langKey}`] = desc
    }
  }

  Object.assign(
    record,
    mapSearchKeywordFields(product.searchKeywords, LANGUAGES)
  )

  const categories = product.categories as CategoryReference[] | undefined
  if (categories?.length) {
    record.categoryIds = categories.map((c: CategoryReference) => c.id)
  }

  // Map prices per locale — prefer country-specific price, fall back to currency match
  const prices: Price[] = masterVariant.prices ?? []
  const CURRENCY_MAP: Record<string, string> = {
    'en-US': 'USD',
    'de-DE': 'EUR',
  }
  for (const lang of LANGUAGES) {
    const country = lang.split('-')[1]
    const currency = CURRENCY_MAP[lang]
    const prefix = `price_${buildAlgoliaFieldNames(lang).langKey}`
    const selectedPrice: Price | undefined =
      prices.find((p: Price) => p.country === country) ??
      prices.find((p: Price) => !p.country && p.value.currencyCode === currency)

    if (!selectedPrice) {
      continue
    }

    Object.assign(record, mapPriceFields(prefix, selectedPrice))
  }

  const attrFields = extractVariantAttributes(allVariants, filterableAttributes)
  Object.assign(record, attrFields)

  const outOfAssortment = outOfAssortmentLanguages(
    selectionsByLanguage,
    product.id
  )
  if (outOfAssortment.length > 0) {
    record[OUT_OF_ASSORTMENT_ATTR] = outOfAssortment
  }

  return record
}

// ---- facet config ----
export function buildFacetAttributes(
  filterableAttributes: FilterableAttribute[]
): string[] {
  const facetAttributes: string[] = []
  for (const a of filterableAttributes) {
    if (LOCALIZED_ATTR_TYPES.has(a.fieldType)) {
      for (const lang of LANGUAGES) {
        facetAttributes.push(
          `attr_${a.name}_${buildAlgoliaFieldNames(lang).langKey}`
        )
      }
    } else {
      facetAttributes.push(`attr_${a.name}`)
    }
  }
  for (const lang of LANGUAGES) {
    const prefix = `price_${buildAlgoliaFieldNames(lang).langKey}`
    facetAttributes.push(`filterOnly(${prefix}_centAmount)`)
    facetAttributes.push(`filterOnly(${prefix}_discountedCentAmount)`)
  }
  facetAttributes.push(`filterOnly(${OUT_OF_ASSORTMENT_ATTR})`)
  return facetAttributes
}
