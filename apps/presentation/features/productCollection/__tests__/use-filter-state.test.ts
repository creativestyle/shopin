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

describe('useFilterState values', () => {
  const state = (query: string) => {
    search = query
    return renderHook(() => useFilterState('search')).result.current
  }

  it('reads the values the URL gives once', () => {
    expect(
      state(
        `page=2&saleOnly=true&priceMin=100&priceMax=900&filters=${encodeURIComponent('{"color":["red","blue"]}')}`
      )
    ).toEqual({
      currentPage: 2,
      currentSort: SORT_OPTIONS.BEST_MATCH,
      saleOnly: true,
      priceMin: 100,
      priceMax: 900,
      currentFilters: { color: ['red', 'blue'] },
    })
  })

  it('reads repeated, empty and invalid values as the defaults', () => {
    const defaults = {
      currentPage: 1,
      currentSort: SORT_OPTIONS.BEST_MATCH,
      saleOnly: false,
      priceMin: undefined,
      priceMax: undefined,
      currentFilters: undefined,
    }
    expect(
      state(
        'page=2&page=2&saleOnly=true&saleOnly=true&priceMin=1&priceMin=1&priceMax=9&priceMax=9&filters=%7B%7D&filters=%7B%7D'
      )
    ).toEqual(defaults)
    expect(state('page=&sort=&saleOnly=&priceMin=&priceMax=&filters=')).toEqual(
      defaults
    )
    expect(
      state(
        `page=-1&sort=bogus&saleOnly=yes&priceMin=abc&priceMax=1.5&filters=${encodeURIComponent('{"color":5}')}`
      )
    ).toEqual(defaults)
  })
})

describe('useFilterParams filters', () => {
  it('starts from no filters when the URL repeats them', () => {
    const red = encodeURIComponent('{"color":["red"]}')
    search = `filters=${red}&filters=${red}`
    push.mockClear()
    renderHook(() =>
      useFilterParams('search')
    ).result.current.handleFilterToggle('size', 'M')
    expect(push).toHaveBeenCalledWith(
      `/search?filters=${encodeURIComponent('{"size":["M"]}')}`
    )
  })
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
