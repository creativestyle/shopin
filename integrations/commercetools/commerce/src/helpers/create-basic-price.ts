import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import { currencyMinorUnits } from '@core/contracts/core/currency-minor-units'

export interface CreateBasicPriceOptions {
  currency: string
  discountedPriceInCents?: number
  recommendedRetailPriceInCents?: number
  omnibusPriceInCents?: number
  fractionDigits: number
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
  return currencyMinorUnits(value.currencyCode)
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
