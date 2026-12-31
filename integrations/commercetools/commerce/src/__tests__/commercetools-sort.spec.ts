import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SORT_OPTIONS } from '@config/constants'
import { buildSortExpressions } from '../helpers/product-collection-filters'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { fakeStores } from './fake-stores'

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
    [
      SORT_OPTIONS.BEST_SELLING,
      [
        {
          field: 'variants.attributes.units-sold',
          fieldType: 'number',
          order: 'desc',
          mode: 'max',
        },
        NEWEST,
        // distinct on every product: equal counts neither repeat nor skip across pages
        { field: 'id', order: 'asc' },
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
    const sorts = Object.values(SORT_OPTIONS)
    const expressions = sorts.map((sort) =>
      JSON.stringify(buildSortExpressions(sort, 'en-US', PRICES))
    )
    assert.equal(new Set(expressions).size, sorts.length)
  })
})

const UNITS_SOLD = {
  name: 'units-sold',
  label: {},
  type: { name: 'number' },
  attributeConstraint: 'SameForAll',
  isSearchable: true,
}

describe('commercetools offers best-selling', () => {
  for (const [state, attributes, offered, facets] of [
    ['once a product type has the count', [UNITS_SOLD], true, []],
    ['not before the first sales count', [], false, []],
    [
      'not on a count Product Search cannot sort by',
      [{ ...UNITS_SOLD, isSearchable: false }],
      false,
      [],
    ],
    [
      "not on another attribute of the count's name",
      [{ ...UNITS_SOLD, type: { name: 'text' } }],
      false,
      // a searchable text of the shop's own stays a filter
      ['units-sold'],
    ],
  ] as const) {
    it(state, async () => {
      let reads = 0
      let sentSort: unknown
      const answer = (body: object) => ({ execute: async () => ({ body }) })
      const client = {
        productTypes: () => ({
          get: () => {
            reads++
            return answer({
              results: [{ id: 'type-1' }, { id: 'type-2', attributes }],
            })
          },
        }),
        categories: () => ({
          get: () => answer({ results: [{ id: 'c-1', slug: {}, name: {} }] }),
        }),
        products: () => ({
          search: () => ({
            post: ({ body }: { body: { sort: object[] } }) => {
              sentSort = body.sort
              return answer({ results: [] })
            },
          }),
        }),
      } as never
      const cache = new FilterableAttributesCacheService(client)
      const { bestSelling } = await new ProductCollectionService(
        client,
        { getCurrentLanguage: () => 'en-US' },
        cache,
        fakeStores()
      ).getProductCollection('shirts', 1, 24, SORT_OPTIONS.BEST_SELLING)
      assert.equal(bestSelling, offered)
      // a link to it without counts lists by the default
      const sort = offered ? SORT_OPTIONS.BEST_SELLING : SORT_OPTIONS.NEWEST
      assert.deepEqual(sentSort, buildSortExpressions(sort, 'en-US', PRICES))
      // the count is a number, so no facet; both answers come from one read
      const filterable = await cache.getFilterableAttributes()
      assert.deepEqual(
        filterable.map(({ name }) => name),
        facets
      )
      assert.equal(reads, 1)
    })
  }
})
