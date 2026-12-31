/**
 * @jest-environment node
 */
import { SORT_OPTIONS } from '@config/constants'
import {
  hasActiveRefinements,
  parsePlpSearchParams,
  type PlpSearchParams,
} from '../parse-search-params'

const CLEAN: PlpSearchParams = {
  page: 1,
  sort: SORT_OPTIONS.NEWEST,
  filters: undefined,
  saleOnly: false,
  priceMin: undefined,
  priceMax: undefined,
}

describe('hasActiveRefinements', () => {
  it('is false for the clean URL and for pagination alone', () => {
    expect(hasActiveRefinements(CLEAN)).toBe(false)
    expect(hasActiveRefinements({ ...CLEAN, page: 3 })).toBe(false)
  })

  it('ignores filters without selected values', () => {
    expect(hasActiveRefinements({ ...CLEAN, filters: { color: [] } })).toBe(
      false
    )
  })

  it('is true for any refinement', () => {
    expect(
      hasActiveRefinements({ ...CLEAN, sort: SORT_OPTIONS.PRICE_ASC })
    ).toBe(true)
    expect(
      hasActiveRefinements({ ...CLEAN, filters: { color: ['red'] } })
    ).toBe(true)
    expect(hasActiveRefinements({ ...CLEAN, saleOnly: true })).toBe(true)
    expect(hasActiveRefinements({ ...CLEAN, priceMin: 0 })).toBe(true)
    expect(hasActiveRefinements({ ...CLEAN, priceMax: 100 })).toBe(true)
  })
})

describe('parsePlpSearchParams sort', () => {
  it('reads a category without sort as newest, an unrefined URL', () => {
    expect(parsePlpSearchParams({}).sort).toBe(SORT_OPTIONS.NEWEST)
    expect(hasActiveRefinements(parsePlpSearchParams({}))).toBe(false)
  })

  it('reads best match, which a category does not offer, as newest', () => {
    expect(parsePlpSearchParams({ sort: 'best-match' }).sort).toBe(
      SORT_OPTIONS.NEWEST
    )
  })
})

describe('parsePlpSearchParams saleOnly', () => {
  it.each([
    ['true', true],
    ['false', false],
    ['yes', false],
    [undefined, false],
  ])('reads %p as %p', (saleOnly, read) => {
    expect(parsePlpSearchParams({ saleOnly }).saleOnly).toBe(read)
  })
})

describe('parsePlpSearchParams values the BFF refuses', () => {
  it('reads a page above the maximum as page 1 and an empty price as none', () => {
    const refused = { page: '10001', priceMin: '', priceMax: '' }
    expect(parsePlpSearchParams(refused)).toEqual(CLEAN)
    expect(parsePlpSearchParams({ page: '10000' }).page).toBe(10_000)
  })
})
