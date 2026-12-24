import { render, screen } from '@testing-library/react'
import { createPendingNavigation } from '@/test-utils/pending-navigation'
import {
  ListingNavigationProvider,
  ListingResults,
  useListingNavigation,
} from '../listing-navigation'
import { useFilterParams, useFilterState } from '../use-filter-params'

let mockNavigation = createPendingNavigation('/c/shirts')
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: (url: string) => mockNavigation.push(url) }),
  useSearchParams: () => mockNavigation.useSearchParams(),
  usePathname: () => mockNavigation.usePathname(),
}))

/** Two brand boxes, Sale only, a sort, the next page and the results, all on one listing. */
function Controls() {
  const { handleFilterToggle, handleSaleOnlyToggle, handleSortChange } =
    useFilterParams('category')
  const { currentFilters, saleOnly } = useFilterState('category')
  const { goToPage } = useListingNavigation()
  const brands = currentFilters?.brand ?? []
  return (
    <>
      {['Nike', 'Puma'].map((brand) => (
        <label key={brand}>
          <input
            type='checkbox'
            checked={brands.includes(brand)}
            onChange={() => handleFilterToggle('brand', brand)}
          />
          {brand}
        </label>
      ))}
      <label>
        <input
          type='checkbox'
          checked={saleOnly}
          onChange={(e) => handleSaleOnlyToggle(e.target.checked)}
        />
        Sale only
      </label>
      <button
        type='button'
        onClick={() => handleSortChange('price-asc')}
      >
        Cheapest first
      </button>
      <button
        type='button'
        onClick={() => goToPage(2)}
      >
        Next page
      </button>
      <ListingResults>
        <p>results</p>
      </ListingResults>
    </>
  )
}

function renderListing(url: string) {
  mockNavigation = createPendingNavigation(url)
  render(
    <ListingNavigationProvider>
      <Controls />
    </ListingNavigationProvider>,
    { wrapper: mockNavigation.wrapper }
  )
  return { click: mockNavigation.click }
}

const pushedQuery = (call: number) =>
  new URL(mockNavigation.push.mock.calls[call][0], 'http://shop.test')
    .searchParams

describe('a listing changed again before its page is in', () => {
  it('keeps the first change: two quick brand ticks ask for both', async () => {
    const user = renderListing('/c/shirts')

    await user.click(screen.getByRole('checkbox', { name: 'Nike' }))
    await user.click(screen.getByRole('checkbox', { name: 'Puma' }))

    expect(pushedQuery(1).get('filters')).toBe('{"brand":["Nike","Puma"]}')
  })

  it('shows each tick at once, before the page is in, and keeps both once it is', async () => {
    const user = renderListing('/c/shirts')

    await user.click(screen.getByRole('checkbox', { name: 'Nike' }))
    expect(screen.getByRole('checkbox', { name: 'Nike' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Puma' }))
    await mockNavigation.arrive()

    expect(screen.getByRole('checkbox', { name: 'Nike' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Puma' })).toBeChecked()
  })

  it('pages from the sort just chosen, and drops the page on a refinement', async () => {
    const user = renderListing('/c/shirts?page=3&saleOnly=true')

    await user.click(screen.getByRole('button', { name: 'Cheapest first' }))
    await user.click(screen.getByRole('button', { name: 'Next page' }))

    expect(pushedQuery(0).toString()).toBe('saleOnly=true&sort=price-asc')
    expect(pushedQuery(1).toString()).toBe(
      'saleOnly=true&sort=price-asc&page=2'
    )
  })

  it('marks the results busy and dims them until the page is in', async () => {
    const user = renderListing('/c/shirts')
    const results = screen.getByText('results').parentElement

    expect(results).toHaveAttribute('aria-busy', 'false')
    await user.click(screen.getByRole('checkbox', { name: 'Sale only' }))
    expect(results).toHaveAttribute('aria-busy', 'true')
    expect(results).toHaveClass('opacity-50', 'pointer-events-none')

    await mockNavigation.arrive()
    expect(results).toHaveAttribute('aria-busy', 'false')
    expect(results).not.toHaveClass('opacity-50')
  })
})
