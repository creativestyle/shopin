/**
 * @jest-environment node
 */
import { SORT_OPTIONS, type Listing } from '@config/constants'
import {
  parseFilters,
  parsePlpSearchParams,
  searchParamsToRecord,
  type PlpSearchParams,
} from '../parse-search-params'

const filters = (value: unknown) => JSON.stringify(value)

const DEFAULTS: Record<Listing, PlpSearchParams> = {
  category: {
    page: 1,
    sort: SORT_OPTIONS.NEWEST,
    filters: undefined,
    saleOnly: false,
    priceMin: undefined,
    priceMax: undefined,
  },
  search: {
    page: 1,
    sort: SORT_OPTIONS.BEST_MATCH,
    filters: undefined,
    saleOnly: false,
    priceMin: undefined,
    priceMax: undefined,
  },
}

const VALID = {
  page: ['3', 3],
  sort: ['price-asc', SORT_OPTIONS.PRICE_ASC],
  filters: [filters({ color: ['red'] }), { color: ['red'] }],
  saleOnly: ['true', true],
  priceMin: ['1000', 1000],
  priceMax: ['5000', 5000],
} as const

const INVALID: Record<keyof PlpSearchParams, string[]> = {
  page: ['abc', '0', '-3', '1.5', '2abc'],
  sort: ['bogus', 'PRICE-ASC'],
  filters: [
    '{bad',
    'null',
    '5',
    filters(['red']),
    filters({ color: 'red' }),
    filters({ color: [5] }),
  ],
  saleOnly: ['yes', 'TRUE'],
  priceMin: ['abc', '-5', '1.5', 'Infinity'],
  priceMax: ['abc', '-5', '1.5', 'Infinity'],
}

const PARAMS = Object.keys(VALID) as (keyof PlpSearchParams)[]

describe.each(['category', 'search'] as const)(
  'parsePlpSearchParams on a %s',
  (listing) => {
    const parse = (search: Record<string, string | string[]>) =>
      parsePlpSearchParams(search, listing)

    it('reads a URL without parameters as the defaults', () => {
      expect(parse({})).toEqual(DEFAULTS[listing])
    })

    it.each(PARAMS)('keeps a valid %s', (param) => {
      const [raw, parsed] = VALID[param]
      expect(parse({ [param]: raw })[param]).toEqual(parsed)
    })

    it.each(PARAMS)('reads a repeated %s as its default', (param) => {
      const [raw] = VALID[param]
      expect(parse({ [param]: [raw, raw] })[param]).toEqual(
        DEFAULTS[listing][param]
      )
    })

    it.each(PARAMS)('reads an empty %s as its default', (param) => {
      expect(parse({ [param]: '' })[param]).toEqual(DEFAULTS[listing][param])
      expect(parse({ [param]: ' ' })[param]).toEqual(DEFAULTS[listing][param])
    })

    it.each(
      PARAMS.flatMap((param) =>
        INVALID[param].map((raw) => [param, raw] as const)
      )
    )('reads %s=%s as its default', (param, raw) => {
      expect(parse({ [param]: raw })[param]).toEqual(DEFAULTS[listing][param])
    })

    it('keeps the valid parameters next to an invalid one', () => {
      expect(
        parse({
          page: '2',
          sort: 'price-desc',
          saleOnly: ['true', 'true'],
          priceMin: 'abc',
          priceMax: '900',
        })
      ).toEqual({
        ...DEFAULTS[listing],
        page: 2,
        sort: SORT_OPTIONS.PRICE_DESC,
        priceMax: 900,
      })
    })
  }
)

describe('parseFilters', () => {
  it('keeps several values of a facet and several facets', () => {
    const selected = { color: ['red', 'blue'], size: ['M'] }
    expect(parseFilters(filters(selected))).toEqual(selected)
    expect(parseFilters([filters(selected)])).toEqual(selected)
  })

  it('keeps a value given twice once', () => {
    expect(parseFilters(filters({ color: ['red', 'red', 'blue'] }))).toEqual({
      color: ['red', 'blue'],
    })
  })

  it('reads no parameter as no filters', () => {
    expect(parseFilters(undefined)).toBeUndefined()
    expect(parseFilters([])).toBeUndefined()
  })
})

describe('searchParamsToRecord', () => {
  it('gives a parameter once as a value and a repeated one as a list', () => {
    expect(
      searchParamsToRecord(
        new URLSearchParams('page=2&saleOnly=true&saleOnly=true')
      )
    ).toEqual({ page: '2', saleOnly: ['true', 'true'] })
  })

  it('reads missing search params as an empty query', () => {
    expect(searchParamsToRecord(null)).toEqual({})
  })
})
