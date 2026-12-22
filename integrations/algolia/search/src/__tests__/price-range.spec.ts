import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  algoliaPriceMoney,
  mapAlgoliaPriceRange,
} from '../mappers/algolia-price-range'

const hit = (fields: Record<string, unknown>) => ({
  objectID: 'p-1',
  ...fields,
})

describe('Algolia price range', () => {
  it("is the price field's stats, in the currency and decimal places given", () => {
    const stats = {
      hits: [],
      facets_stats: { price_de_DE_centAmount: { min: 990.4, max: 18989.6 } },
    }
    assert.deepEqual(
      mapAlgoliaPriceRange(stats as never, 'price_de_DE_centAmount', {
        currency: 'EUR',
        fractionDigits: 2,
      }),
      {
        minPriceInCents: 990,
        maxPriceInCents: 18990,
        currency: 'EUR',
        fractionDigits: 2,
      }
    )
  })

  it('is none without stats for the price field', () => {
    assert.equal(
      mapAlgoliaPriceRange({ hits: [] } as never, 'price_en_US_centAmount', {
        currency: 'USD',
        fractionDigits: 2,
      }),
      undefined
    )
  })

  it("takes the currency and decimal places of a hit's price in the language", () => {
    assert.deepEqual(
      algoliaPriceMoney(
        [
          hit({}),
          hit({ price_de_DE_currency: 'EUR', price_de_DE_fractionDigits: 3 }),
        ],
        'de-DE'
      ),
      { currency: 'EUR', fractionDigits: 3 }
    )
  })

  it("falls back to the language's currency and its ISO 4217 decimal places", () => {
    assert.deepEqual(algoliaPriceMoney([], 'en-US'), {
      currency: 'USD',
      fractionDigits: 2,
    })
    assert.deepEqual(
      algoliaPriceMoney([hit({ price_de_DE_currency: 'JPY' })], 'de-DE'),
      { currency: 'JPY', fractionDigits: 0 }
    )
  })
})
