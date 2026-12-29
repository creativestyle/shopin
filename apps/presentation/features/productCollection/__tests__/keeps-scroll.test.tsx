import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { SORT_OPTIONS } from '@config/constants'
import { stubObservers } from '@/test-utils/observers'
import { ActiveFilters } from '../components/active-filters'
import { FilterDrawer } from '../filter-drawer'
import { useFilterParams } from '../hooks/use-filter-params'

const push = jest.fn()
const SEARCH = `filters=${encodeURIComponent('{"color":["red"]}')}&saleOnly=true&page=2`
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/c/shirts',
  useSearchParams: () => new URLSearchParams(SEARCH),
}))

beforeAll(stubObservers)
beforeEach(() => push.mockClear())

/** Every navigation `change` makes keeps the page where it is scrolled to */
const expectEveryPushKeepsScroll = (change: () => void) => {
  change()
  expect(push).toHaveBeenCalled()
  for (const [, options] of push.mock.calls) {
    expect(options).toEqual({ scroll: false })
  }
}

describe('applying or removing a filter keeps the scroll position', () => {
  const filterParams = () =>
    renderHook(() => useFilterParams('category')).result.current

  it.each([
    ['a facet value', () => filterParams().handleFilterToggle('size', 'M')],
    ['sale only', () => filterParams().handleSaleOnlyToggle(false)],
    [
      'a price range',
      () => filterParams().applyPriceRange(2000, 4000, 1200, 5000),
    ],
    ['a sort', () => filterParams().handleSortChange(SORT_OPTIONS.PRICE_ASC)],
  ])('from the toolbar and the drawer: %s', (_, change) => {
    expectEveryPushKeepsScroll(change)
  })

  it.each([
    ['removing a chip', 'productCollection.filters.removeChipAria'],
    ['clearing all filters', 'productCollection.filters.clearAll'],
  ])('above the list: %s', (_, name) => {
    render(<ActiveFilters saleOnly />)
    expectEveryPushKeepsScroll(() =>
      fireEvent.click(screen.getAllByRole('button', { name })[0]!)
    )
  })

  it('in the drawer: resetting all', () => {
    render(
      <FilterDrawer
        open
        onOpenChange={jest.fn()}
        currentSort={SORT_OPTIONS.NEWEST}
        sortOptions={[]}
        currentSortLabel=''
        facets={[]}
        saleOnly
        onSortChange={jest.fn()}
        onFilterToggle={jest.fn()}
        onSaleOnlyToggle={jest.fn()}
        onPriceRangeApply={jest.fn()}
      />
    )
    expectEveryPushKeepsScroll(() =>
      fireEvent.click(
        screen.getByRole('button', {
          name: 'productCollection.filters.resetAll',
        })
      )
    )
  })
})
