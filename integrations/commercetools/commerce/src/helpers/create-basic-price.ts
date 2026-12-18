import type { BasicPriceResponse } from '@core/contracts/core/basic-price'

export interface CreateBasicPriceOptions {
  currency: string
  discountedPriceInCents?: number
  recommendedRetailPriceInCents?: number
  omnibusPriceInCents?: number
  fractionDigits: number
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
export function moneyFractionDigits(value: {
  type: 'centPrecision' | 'highPrecision'
  currencyCode: string
  fractionDigits: number
}): number {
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

export function createBasicPrice(
  regularPriceInCents: number | undefined,
  options: CreateBasicPriceOptions
): BasicPriceResponse | undefined {
  if (regularPriceInCents === undefined) {
    return undefined
  }

  return {
    regularPriceInCents,
    currency: options.currency,
    fractionDigits: options.fractionDigits,
    ...(options.discountedPriceInCents !== undefined && {
      discountedPriceInCents: options.discountedPriceInCents,
    }),
    ...(options.recommendedRetailPriceInCents !== undefined && {
      recommendedRetailPriceInCents: options.recommendedRetailPriceInCents,
    }),
    ...(options.omnibusPriceInCents !== undefined && {
      omnibusPriceInCents: options.omnibusPriceInCents,
    }),
  }
}
