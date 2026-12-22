import { getLocale, urlPrefixToRfc } from '@config/constants'

/** The currency of the store at `urlPrefix`, the one its prices are listed in */
export function storeCurrency(urlPrefix: string): string {
  return getLocale(urlPrefixToRfc(urlPrefix)).currency
}

/** The currency's decimal places: 2 for EUR, 0 for JPY, 3 for KWD */
export function currencyFractionDigits(currency: string): number {
  return (
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  )
}

/** An amount in minor units as a number input shows it: 1299 EUR → "12.99", 1200 JPY → "1200" */
export function formatPriceInput(minorUnits: number, currency: string): string {
  const digits = currencyFractionDigits(currency)
  return (minorUnits / 10 ** digits).toFixed(digits)
}

/** A typed amount in minor units of `currency` ("12.99" EUR → 1299, "1200" JPY → 1200); 0 when unreadable */
export function parsePriceInput(value: string, currency: string): number {
  const parsed = parseFloat(value)
  return isNaN(parsed)
    ? 0
    : Math.round(parsed * 10 ** currencyFractionDigits(currency))
}

/** An amount in minor units with its currency, as `urlPrefix`'s language writes it: ¥1,200, 12,99 € */
export function formatRangePrice(
  minorUnits: number,
  currency: string,
  urlPrefix: string
): string {
  const digits = currencyFractionDigits(currency)
  return new Intl.NumberFormat(urlPrefixToRfc(urlPrefix), {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minorUnits / 10 ** digits)
}

/** The currency's symbol as `urlPrefix`'s language writes it: $, €, ¥, KWD */
export function currencySymbol(currency: string, urlPrefix: string): string {
  return (
    new Intl.NumberFormat(urlPrefixToRfc(urlPrefix), {
      style: 'currency',
      currency,
    })
      .formatToParts(0)
      .find((part) => part.type === 'currency')?.value ?? currency
  )
}
