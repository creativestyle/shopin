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

// ISO 4217 minor units where Intl (CLDR display digits) differs; all others match (ISO 4217 list of 2026-09-17)
const ISO_4217_DIGITS: Record<string, number> = {
  AFN: 2,
  ALL: 2,
  COP: 2,
  HUF: 2,
  IDR: 2,
  IQD: 3,
  IRR: 2,
  KPW: 2,
  LAK: 2,
  LBP: 2,
  MGA: 2,
  MMK: 2,
  PKR: 2,
  SOS: 2,
  SYP: 2,
  YER: 2,
}

/**
 * The digits of the money's centAmount: a highPrecision centAmount is in the currency's ISO 4217 default digits;
 * its own fractionDigits are those of preciseAmount.
 */
export function moneyFractionDigits(value: PlatformPrice['value']): number {
  if (value.type === 'centPrecision') {
    return value.fractionDigits
  }
  return (
    ISO_4217_DIGITS[value.currencyCode] ??
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency: value.currencyCode,
    }).resolvedOptions().maximumFractionDigits!
  )
}

/** The record fields of a product's price in one language, named `<prefix>_centAmount` and so on. */
export function mapPriceFields(
  prefix: string,
  price: PlatformPrice
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    [`${prefix}_centAmount`]: price.value.centAmount,
    [`${prefix}_currency`]: price.value.currencyCode,
    [`${prefix}_fractionDigits`]: moneyFractionDigits(price.value),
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
