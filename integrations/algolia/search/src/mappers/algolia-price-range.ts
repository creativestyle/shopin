import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import { currencyFractionDigits, resolveCurrencyFromLanguage } from '@core/i18n'
import type { SearchResponse } from 'algoliasearch'
import type { AlgoliaProductHit } from './algolia-hit-to-product'
import { buildAlgoliaFieldNames } from './algolia-query-utils'

type PriceMoney = Pick<PriceRange, 'currency' | 'fractionDigits'>

/** The currency and decimal places of the language's prices: a hit's, else the language's currency and its ISO 4217 ones */
export function algoliaPriceMoney(
  hits: AlgoliaProductHit[],
  language: string
): PriceMoney {
  const prefix = `price_${buildAlgoliaFieldNames(language).langKey}`
  const priced = hits.find(
    (hit) => typeof hit[`${prefix}_currency`] === 'string'
  )
  const currency =
    (priced?.[`${prefix}_currency`] as string | undefined) ??
    resolveCurrencyFromLanguage(language)
  const digits = priced?.[`${prefix}_fractionDigits`]
  return {
    currency,
    fractionDigits:
      typeof digits === 'number' ? digits : currencyFractionDigits(currency),
  }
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
