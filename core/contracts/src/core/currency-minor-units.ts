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

/** The currency's ISO 4217 minor units: the digits of an amount in minor units when nothing else names them. */
export function currencyMinorUnits(currency: string): number {
  return (
    ISO_4217_DIGITS[currency] ??
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits!
  )
}
