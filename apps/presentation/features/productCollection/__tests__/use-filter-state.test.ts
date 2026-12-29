import { renderHook } from '@testing-library/react'
import { SORT_OPTIONS, type Listing } from '@config/constants'
import { useFilterParams, useFilterState } from '../hooks/use-filter-params'

let search = ''
const push = jest.fn()
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push }),
  usePathname: () => '/search',
}))

const currentSort = (listing: Listing, query: string) => {
  search = query
  return renderHook(() => useFilterState(listing)).result.current.currentSort
}

describe('useFilterState sort', () => {
  it('keeps an offered sort from the URL', () => {
    expect(currentSort('search', 'sort=price-desc')).toBe(
      SORT_OPTIONS.PRICE_DESC
    )
  })

  it.each(['', 'sort=top-sellers', 'sort=bogus'])(
    'shows the default the BFF lists by for "%s"',
    (query) => {
      expect(currentSort('search', query)).toBe(SORT_OPTIONS.BEST_MATCH)
      expect(currentSort('category', query)).toBe(SORT_OPTIONS.NEWEST)
    }
  )

  it('shows a category newest first when the URL asks for best match', () => {
    expect(currentSort('category', 'sort=best-match')).toBe(SORT_OPTIONS.NEWEST)
  })
})

describe('useFilterState price', () => {
  it.each([
    ['0', '1000000000000', 0, 1_000_000_000_000],
    ['2000000000000', '2000000000000', undefined, undefined],
    ['-1', '12.5', undefined, undefined],
    ['', 'x', undefined, undefined],
  ])(
    'reads "%s" to "%s" as the BFF takes it',
    (min, max, priceMin, priceMax) => {
      search = `priceMin=${min}&priceMax=${max}`
      const { result } = renderHook(() => useFilterState('search'))
      expect(result.current).toMatchObject({ priceMin, priceMax })
    }
  )
})

describe('useFilterParams sort', () => {
  const choose = (listing: Listing, sort: string) => {
    search = 'page=2'
    push.mockClear()
    renderHook(() => useFilterParams(listing)).result.current.handleSortChange(
      sort
    )
    return push.mock.calls[0][0]
  }

  it("leaves the listing's default out of the URL", () => {
    expect(choose('search', SORT_OPTIONS.BEST_MATCH)).toBe('/search')
    expect(choose('category', SORT_OPTIONS.NEWEST)).toBe('/search')
  })

  it('writes any other sort into the URL', () => {
    expect(choose('search', SORT_OPTIONS.NEWEST)).toBe('/search?sort=newest')
  })
})
