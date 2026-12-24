import { currencyMinorUnits } from '@core/contracts/core/currency-minor-units'
import { buildAlgoliaFieldNames } from './algolia-query-utils'

/** A price as the commerce platform holds it: only what the index reads. */
interface PlatformPrice {
  value: {
    type: 'centPrecision' | 'highPrecision'
    currencyCode: string
    centAmount: number
    fractionDigits: number
  }
  discounted?: { value?: { centAmount?: number } }
  custom?: { fields?: Record<string, unknown> }
}

/** The record fields of a product's price in one language, named `<prefix>_centAmount` and so on. */
export function mapPriceFields(
  prefix: string,
  price: PlatformPrice
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    [`${prefix}_centAmount`]: price.value.centAmount,
    // The amount after product discounts, as commercetools' currentCentAmount
    [`${prefix}_currentCentAmount`]:
      price.discounted?.value?.centAmount ?? price.value.centAmount,
    [`${prefix}_currency`]: price.value.currencyCode,
    // a highPrecision centAmount is in the currency's ISO 4217 default digits; its own are preciseAmount's
    [`${prefix}_fractionDigits`]:
      price.value.type === 'centPrecision'
        ? price.value.fractionDigits
        : currencyMinorUnits(price.value.currencyCode),
  }
  if (price.discounted?.value?.centAmount != null) {
    fields[`${prefix}_discountedCentAmount`] = price.discounted.value.centAmount
  }
  const custom = price.custom?.fields
  if (custom?.recommendedRetailPrice != null) {
    fields[`${prefix}_rrpCentAmount`] = custom.recommendedRetailPrice
  }
  if (custom?.omnibusPrice != null) {
    fields[`${prefix}_omnibusCentAmount`] = custom.omnibusPrice
  }
  return fields
}

/** The price attributes the index facets per language: the shown price as a facet, for its range; the discount for the sale filter. */
export function buildPriceFacetAttributes(
  languages: readonly string[]
): string[] {
  return languages.flatMap((language) => {
    const { priceField, discountedPriceField } =
      buildAlgoliaFieldNames(language)
    return [priceField, `filterOnly(${discountedPriceField})`]
  })
}
