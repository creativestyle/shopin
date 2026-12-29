import { urlPrefixToRfc } from '@config/constants'
import { currencyMinorUnits } from '@core/contracts/core/currency-minor-units'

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
  // The amount is in the currency's minor unit; without fractionDigits, the currency's ISO 4217 minor units
  // (HUF 2, JPY 0, KWD 3), shown in Intl's display digits.
  const digits = fractionDigits ?? currencyMinorUnits(currency)

  return formatter.format(priceInCents / 10 ** digits)
}

export function formatPriceWithPrefix(
  priceInCents: number,
  urlPrefix: string,
  options: FormatPriceOptions
): string {
  return formatPrice(priceInCents, urlPrefixToRfc(urlPrefix), options)
}
