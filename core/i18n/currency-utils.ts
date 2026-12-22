import { getLocale } from '@config/constants'

/** Resolves the currency code for a given RFC 5646 language tag. */
export function resolveCurrencyFromLanguage(language: string): string {
  return getLocale(language).currency
}

// ISO 4217 minor units (list one, published 2026-09-17) of the currencies with other than 2 decimal places
const ISO_4217_DECIMALS: Record<string, number> = {
  ...Object.fromEntries(
    'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'
      .split(' ')
      .map((code) => [code, 0])
  ),
  ...Object.fromEntries(
    'BHD IQD JOD KWD LYD OMR TND'.split(' ').map((code) => [code, 3])
  ),
  CLF: 4,
  UYW: 4,
}

/** The decimal places of an ISO 4217 currency: 2 for EUR, 0 for JPY, 3 for KWD */
export function currencyFractionDigits(currency: string): number {
  return ISO_4217_DECIMALS[currency.toUpperCase()] ?? 2
}
