import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { AttributeGroupApiResponse } from '../schemas/attribute-group'
import type { AttributeDefinitionApiResponse } from '../schemas/attribute'
import { TypedMoneyApiResponseSchema } from '../schemas/price'
import type { LocalizedStringApiResponse } from '../schemas/localized-string'
import type { ProductProjectionApiResponse } from '../schemas/product-projection'
import type { ProductTailoringDataApiResponse } from '../schemas/product-tailoring'
import type { ProductVariantApiResponse } from '../schemas/product-variant'
import { parseColorPair } from '../helpers/color-utils'
import { descriptionToRichText } from '../helpers/description-to-rich-text'
import { getLocalizedString } from '../helpers/get-localized-string'
import { mergeLocalized } from './product-tailoring'

type AttributeType = NonNullable<AttributeDefinitionApiResponse['type']>

/** The date in UTC; `undefined` for an invalid one, on which Intl throws. */
function formatDate(
  value: unknown,
  language: string,
  timeStyle?: 'short'
): string | undefined {
  const date = new Date(String(value))
  const options = { dateStyle: 'medium', timeStyle, timeZone: 'UTC' } as const
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleString(language, options)
}

/** A plain or localized text in the language. */
function readText(value: unknown, language: string): string {
  const text =
    typeof value === 'string'
      ? value
      : getLocalizedString(Object(value), language)
  return text?.trim() ?? ''
}

/** A whole colour code; a hex one has six digits, as `#240` may be a grit or a steel grade. */
const COLOR_CODE = /^(#[0-9a-f]{6}|rgb\(.*\)|hsl\(.*\))$/i

/** The text without its colour code (`Black:#000000`), as in the variant options; a bare code is not shown. */
function formatText(value: unknown, language: string): string {
  const text = readText(value, language)
  const pair = parseColorPair(text)
  return COLOR_CODE.test(pair?.color ?? text) ? (pair?.label ?? '') : text
}

/** The value as shown in the language; `undefined` for a type the page does not show (references, nested ones). */
function formatValue(
  type: AttributeType,
  value: unknown,
  language: string
): string | boolean | undefined {
  switch (type.name) {
    case 'text':
    case 'ltext':
      return formatText(value, language)
    case 'enum':
    case 'lenum':
      return formatText(Object(value).label, language)
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined
    case 'number':
      return typeof value === 'number'
        ? value.toLocaleString(language, { maximumFractionDigits: 20 })
        : undefined
    case 'money': {
      const money = TypedMoneyApiResponseSchema.safeParse(value).data
      return (
        money &&
        (money.centAmount / 10 ** money.fractionDigits).toLocaleString(
          language,
          { style: 'currency', currency: money.currencyCode }
        )
      )
    }
    case 'date':
      return formatDate(value, language)
    case 'datetime':
      return formatDate(value, language, 'short')
    case 'time':
      return typeof value === 'string' ? value.slice(0, 5) : undefined
    case 'set': {
      const { elementType } = type
      return elementType && Array.isArray(value)
        ? value
            .map((v) => formatValue(elementType, v, language))
            .filter((v) => typeof v === 'string' && v)
            .join(', ')
        : undefined
    }
    default:
      return undefined
  }
}

/**
 * The groups' attributes as the page shows them: the product's and the variant's, with the store's tailored ones over
 * them: a localized text only in the languages the tailoring sets, any other value whole. A `MultiLine` text is long
 * content and becomes a section of its own. One without a value is left out, and so is a group without any; an
 * attribute in several groups shows in the first.
 */
export function mapProductAttributes(
  groups: AttributeGroupApiResponse[],
  product: ProductProjectionApiResponse,
  variant: ProductVariantApiResponse,
  tailoring: ProductTailoringDataApiResponse | undefined,
  language: string
): Required<
  Pick<ProductDetailsResponse, 'attributeGroups' | 'contentSections'>
> {
  // By id, else sku, as applyTailoring matches them
  const tailoredVariant = tailoring?.variants?.find((v) =>
    v.id !== undefined
      ? v.id === variant.id
      : v.sku !== undefined && v.sku === variant.sku
  )
  const definitions = new Map(
    product.productType?.obj?.attributes?.map((def) => [def.name, def])
  )
  const values = new Map<string, unknown>()
  for (const source of [product, tailoring, variant, tailoredVariant]) {
    const isTailored = source === tailoring || source === tailoredVariant
    for (const { name, value } of source?.attributes ?? []) {
      if (isTailored && definitions.get(name)?.type?.name === 'ltext') {
        const own = values.get(name) as LocalizedStringApiResponse | undefined
        values.set(
          name,
          mergeLocalized(own, value as LocalizedStringApiResponse)
        )
      } else if (!isTailored || typeof value !== 'string' || value.trim()) {
        values.set(name, value)
      }
    }
  }
  const contentSections: NonNullable<
    ProductDetailsResponse['contentSections']
  > = []

  const attributeGroups = groups.map(({ key = '', name, attributes }) => ({
    key,
    label: getLocalizedString(name, language) || key,
    attributes: attributes.flatMap(({ key: attribute }) => {
      const raw = values.get(attribute)
      const definition = definitions.get(attribute)
      values.delete(attribute)
      if (!definition?.type) {
        return []
      }
      const label = getLocalizedString(definition.label, language) || attribute
      if (
        definition.inputHint === 'MultiLine' &&
        /^l?text$/.test(definition.type.name)
      ) {
        const content = descriptionToRichText(readText(raw, language))
        if (content.content?.length) {
          contentSections.push({ title: label, content })
        }
        return []
      }
      const value = formatValue(definition.type, raw, language)
      return value === undefined || value === ''
        ? []
        : [{ name: attribute, label, value }]
    }),
  }))

  return {
    attributeGroups: attributeGroups.filter((g) => g.attributes.length > 0),
    contentSections,
  }
}
