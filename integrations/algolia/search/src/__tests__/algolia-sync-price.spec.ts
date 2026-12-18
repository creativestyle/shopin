import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mapPriceFields } from '../mappers/algolia-price'

describe('mapPriceFields', () => {
  for (const [currencyCode, centAmount, fractionDigits] of [
    ['EUR', 1235, 2],
    ['JPY', 1200, 0],
    // ISO 4217 gives HUF 2 digits, Intl 0
    ['HUF', 10000, 2],
  ] as const) {
    it(`indexes a highPrecision ${currencyCode} price in the currency's ${fractionDigits} digits, not the precise amount's`, () => {
      const fields = mapPriceFields('price_de_DE', {
        value: {
          type: 'highPrecision',
          currencyCode,
          centAmount,
          fractionDigits: 4,
        },
      })

      assert.deepEqual(fields, {
        price_de_DE_centAmount: centAmount,
        price_de_DE_currency: currencyCode,
        price_de_DE_fractionDigits: fractionDigits,
      })
    })
  }
})
