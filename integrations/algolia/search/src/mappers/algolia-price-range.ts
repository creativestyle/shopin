import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import { currencyMinorUnits } from '@core/contracts/core/currency-minor-units'
import { resolveCurrencyFromLanguage } from '@core/i18n'
import type { SearchResponse } from 'algoliasearch'
import type { AlgoliaProductHit } from './algolia-hit-to-product'
import { buildAlgoliaFieldNames } from './algolia-query-utils'

type PriceMoney = Required<Pick<PriceRange, 'currency' | 'fractionDigits'>>

/** The currency of the language's prices (a hit's, else the language's) and its ISO 4217 decimal places, those of a cent amount */
export function algoliaPriceMoney(
  hits: AlgoliaProductHit[],
  language: string
): PriceMoney {
  const field = `price_${buildAlgoliaFieldNames(language).langKey}_currency`
  const currency =
    (hits.find((hit) => typeof hit[field] === 'string')?.[field] as
      | string
      | undefined) ?? resolveCurrencyFromLanguage(language)
  return { currency, fractionDigits: currencyMinorUnits(currency) }
}

export function mapAlgoliaPriceRange(
  statsResponse: SearchResponse<AlgoliaProductHit>,
  priceField: string,
  money: PriceMoney
): PriceRange | undefined {
  const stats = (
    statsResponse as SearchResponse<AlgoliaProductHit> & {
      facets_stats?: Record<string, { min: number; max: number }>
    }
  ).facets_stats?.[priceField]
  if (!stats) {
    return undefined
  }

  return {
    minPriceInCents: Math.floor(stats.min),
    maxPriceInCents: Math.ceil(stats.max),
    ...money,
  }
}
