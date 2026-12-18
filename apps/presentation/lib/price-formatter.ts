import { urlPrefixToRfc } from '@config/constants'

interface FormatPriceOptions {
  currency: string
  fractionDigits?: number
}

export function formatPrice(
  priceInCents: number,
  locale: string,
  options: FormatPriceOptions
): string {
  const { currency, fractionDigits } = options

  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
  // The amount is in the currency's minor unit; without fractionDigits, Intl uses the currency's own (JPY 0, KWD 3).
  // Intl always resolves it for a currency style; the default only satisfies the optional type.
  const { maximumFractionDigits = 2 } = formatter.resolvedOptions()

  return formatter.format(priceInCents / 10 ** maximumFractionDigits)
}

export function formatPriceWithPrefix(
  priceInCents: number,
  urlPrefix: string,
  options: FormatPriceOptions
): string {
  return formatPrice(priceInCents, urlPrefixToRfc(urlPrefix), options)
}
