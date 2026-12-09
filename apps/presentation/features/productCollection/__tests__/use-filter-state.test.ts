import { renderHook } from '@testing-library/react'
import { DEFAULT_SORT_OPTION, SORT_OPTIONS } from '@config/constants'
import { useFilterState } from '../hooks/use-filter-params'

let search = ''
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/search',
}))

const currentSort = (query: string) => {
  search = query
  return renderHook(() => useFilterState()).result.current.currentSort
}

describe('useFilterState sort', () => {
  it('keeps an offered sort from the URL', () => {
    expect(currentSort('sort=price-desc')).toBe(SORT_OPTIONS.PRICE_DESC)
  })

  it.each(['', 'sort=top-sellers', 'sort=bogus'])(
    'shows the default the BFF lists by for "%s"',
    (query) => {
      expect(currentSort(query)).toBe(DEFAULT_SORT_OPTION)
    }
  )
})
