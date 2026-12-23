import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SORT_OPTIONS, SORT_OPTIONS_BY_LISTING } from '@config/constants'
import { buildSortExpressions } from '../helpers/product-collection-filters'

const PRICES = { priceCurrency: 'EUR', priceCountry: 'DE' }
const NEWEST = { field: 'createdAt', order: 'desc' }
/** The EUR prices of Germany or no country, without channel or customer group */
const EUR_DE = {
  and: [
    { exact: { field: 'variants.prices.currencyCode', value: 'EUR' } },
    {
      or: [
        { exact: { field: 'variants.prices.country', value: 'DE' } },
        { not: [{ exists: { field: 'variants.prices.country' } }] },
      ],
    },
    { not: [{ exists: { field: 'variants.prices.channel' } }] },
    { not: [{ exists: { field: 'variants.prices.customerGroup' } }] },
  ],
}

describe('commercetools buildSortExpressions', () => {
  for (const [sort, expected] of [
    [
      SORT_OPTIONS.BEST_MATCH,
      [
        { field: 'score', order: 'desc' },
        { field: 'createdAt', order: 'desc' },
      ],
    ],
    [SORT_OPTIONS.NEWEST, [{ field: 'createdAt', order: 'desc' }]],
    [
      SORT_OPTIONS.PRICE_ASC,
      [
        {
          field: 'variants.prices.currentCentAmount',
          order: 'asc',
          filter: EUR_DE,
        },
        NEWEST,
      ],
    ],
    [
      SORT_OPTIONS.PRICE_DESC,
      [
        {
          field: 'variants.prices.currentCentAmount',
          order: 'desc',
          filter: EUR_DE,
        },
        NEWEST,
      ],
    ],
    [
      SORT_OPTIONS.NAME_ASC,
      [{ field: 'name', language: 'de-DE', order: 'asc' }],
    ],
    [
      SORT_OPTIONS.NAME_DESC,
      [{ field: 'name', language: 'de-DE', order: 'desc' }],
    ],
  ] as const) {
    it(`sorts ${sort} by the field its label names`, () => {
      assert.deepEqual(buildSortExpressions(sort, 'de-DE', PRICES), expected)
    })
  }

  it('gives every offered sort option its own expression', () => {
    const sorts = [
      ...new Set([
        ...SORT_OPTIONS_BY_LISTING.search,
        ...SORT_OPTIONS_BY_LISTING.category,
      ]),
    ]
    const expressions = sorts.map((sort) =>
      JSON.stringify(buildSortExpressions(sort, 'en-US', PRICES))
    )
    assert.equal(new Set(expressions).size, sorts.length)
  })
})
