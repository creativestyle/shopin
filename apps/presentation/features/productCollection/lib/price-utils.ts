import { getLocale, urlPrefixToRfc } from '@config/constants'
import { currencyFractionDigits } from '@core/i18n/currency-utils'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'

/** A price range's money: its currency and decimal places */
export interface RangeMoney {
  currency: string
  fractionDigits: number
}

/** The range's money; what it leaves out, the currency of the store at `urlPrefix` and its ISO 4217 decimal places */
export function rangeMoney(
  priceRange: PriceRange | undefined,
  urlPrefix: string
): RangeMoney {
  const currency =
    priceRange?.currency ?? getLocale(urlPrefixToRfc(urlPrefix)).currency
  return {
    currency,
    fractionDigits:
      priceRange?.fractionDigits ?? currencyFractionDigits(currency),
  }
}

/** The slider's bounds: the range widened to whole steps, so Home and End reach its ends once clamped */
export function sliderBounds(
  min: number,
  max: number,
  step: number
): [number, number] {
  return [Math.floor(min / step) * step, Math.ceil(max / step) * step]
}

/** An amount in minor units as a number input shows it: 1299 → "12.99" with 2 decimal places, 1200 → "1200" with 0 */
export function formatPriceInput(
  minorUnits: number,
  fractionDigits: number
): string {
  return (minorUnits / 10 ** fractionDigits).toFixed(fractionDigits)
}

/** A typed amount in minor units ("12.99" → 1299 with 2 decimal places); undefined when it is no amount */
export function parsePriceInput(
  value: string,
  fractionDigits: number
): number | undefined {
  const text = value.trim().replace(',', '.')
  const amount = Number(text)
  return text === '' || !Number.isFinite(amount) || amount < 0
    ? undefined
    : Math.round(amount * 10 ** fractionDigits)
}

/** An amount in minor units with its currency, as `urlPrefix`'s language writes it: ¥1,200, 12,99 € */
export function formatRangePrice(
  minorUnits: number,
  { currency, fractionDigits }: RangeMoney,
  urlPrefix: string
): string {
  return new Intl.NumberFormat(urlPrefixToRfc(urlPrefix), {
    style: 'currency',
    currency,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(minorUnits / 10 ** fractionDigits)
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

/** A slider step of about a hundredth of the range, a 1, 2 or 5 times a power of ten in minor units */
export function sliderStep(min: number, max: number): number {
  const rough = (max - min) / 100
  if (rough <= 1) {
    return 1
  }
  const power = 10 ** Math.floor(Math.log10(rough))
  const factor = [1, 2, 5].find((n) => n * power >= rough) ?? 10
  return factor * power
}
