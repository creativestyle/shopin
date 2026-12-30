import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPriceFacetAttributes,
  mapPriceFields,
} from '../mappers/algolia-price'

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
        price_de_DE_currentCentAmount: centAmount,
        price_de_DE_currency: currencyCode,
        price_de_DE_fractionDigits: fractionDigits,
      })
    })
  }

  for (const [currencyCode, centAmount, fractionDigits] of [
    ['JPY', 1200, 0],
    ['KWD', 12345, 3],
  ] as const) {
    it(`indexes a centPrecision ${currencyCode} price in its own ${fractionDigits} digits`, () => {
      const fields = mapPriceFields('price_de_DE', {
        value: {
          type: 'centPrecision',
          currencyCode,
          centAmount,
          fractionDigits,
        },
      })

      assert.equal(fields.price_de_DE_centAmount, centAmount)
      assert.equal(fields.price_de_DE_fractionDigits, fractionDigits)
    })
  }

  it('indexes the price after product discounts as the regular price when no discount applies', () => {
    const fields = mapPriceFields('price_en_US', {
      value: {
        type: 'centPrecision',
        currencyCode: 'USD',
        centAmount: 2000,
        fractionDigits: 2,
      },
    })

    assert.equal(fields.price_en_US_currentCentAmount, 2000)
    assert.equal(fields.price_en_US_discountedCentAmount, undefined)
  })

  it('indexes the discounted, recommended and lowest recent amounts next to the price', () => {
    const fields = mapPriceFields('price_de_DE', {
      value: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 2000,
        fractionDigits: 2,
      },
      discounted: { value: { centAmount: 1500 } },
      custom: { fields: { recommendedRetailPrice: 2500, omnibusPrice: 1400 } },
    })

    assert.deepEqual(fields, {
      price_de_DE_centAmount: 2000,
      price_de_DE_currentCentAmount: 1500,
      price_de_DE_currency: 'EUR',
      price_de_DE_fractionDigits: 2,
      price_de_DE_discountedCentAmount: 1500,
      price_de_DE_rrpCentAmount: 2500,
      price_de_DE_omnibusCentAmount: 1400,
    })
  })
})

describe('buildPriceFacetAttributes', () => {
  it('facets the price after product discounts, so a search gets its range, and filters on the discount', () => {
    assert.deepEqual(buildPriceFacetAttributes(['en-US', 'de-DE']), [
      'price_en_US_currentCentAmount',
      'filterOnly(price_en_US_discountedCentAmount)',
      'price_de_DE_currentCentAmount',
      'filterOnly(price_de_DE_discountedCentAmount)',
    ])
  })
})
