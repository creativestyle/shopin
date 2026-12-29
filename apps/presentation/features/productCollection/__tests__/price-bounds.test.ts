import { renderHook } from '@testing-library/react'
import { useFilterState } from '../hooks/use-filter-params'
import { parsePlpSearchParams } from '../parse-search-params'

let search = ''
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
}))

const fromSearchPage = (query: string) => {
  search = query
  const { priceMin, priceMax } = renderHook(() => useFilterState('search'))
    .result.current
  return { priceMin, priceMax }
}
const fromCategoryPage = (query: string) => {
  const { priceMin, priceMax } = parsePlpSearchParams(
    Object.fromEntries(new URLSearchParams(query))
  )
  return { priceMin, priceMax }
}

describe.each([
  ['category', fromCategoryPage],
  ['search', fromSearchPage],
])('the price filter a %s URL asks for', (_, read) => {
  it('reads a minimum above the maximum as the range between them', () => {
    expect(read('priceMin=5000&priceMax=1200')).toEqual({
      priceMin: 1200,
      priceMax: 5000,
    })
  })

  it('keeps equal and ordered bounds, and a single one', () => {
    expect(read('priceMin=1200&priceMax=1200')).toEqual({
      priceMin: 1200,
      priceMax: 1200,
    })
    expect(read('priceMin=1200&priceMax=5000')).toEqual({
      priceMin: 1200,
      priceMax: 5000,
    })
    expect(read('priceMax=1200')).toEqual({
      priceMin: undefined,
      priceMax: 1200,
    })
  })
})
