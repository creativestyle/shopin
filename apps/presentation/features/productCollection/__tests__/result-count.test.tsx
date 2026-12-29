import { fireEvent, render, screen, within } from '@testing-library/react'
import { SORT_OPTIONS } from '@config/constants'
import { stubObservers } from '@/test-utils/observers'
import { SearchResultsContent } from '@/features/searchResults/search-results-content'
import { ProductCollectionContent } from '../product-collection-content'
import { ProductCollectionToolbar } from '../product-collection-toolbar'

jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      [ns ? `${ns}.${key}` : key, ...Object.values(values ?? {})].join(' '),
  useLocale: () => 'en',
}))
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/c/shirts',
  useSearchParams: () => new URLSearchParams(),
}))
const mockToolbar = jest.fn((props: object) => {
  void props
  return null
})
jest.mock('../product-collection-toolbar-wrapper', () => ({
  ProductCollectionToolbarWrapper: (props: object) => mockToolbar(props),
}))
jest.mock('@/components/ui/product-grid', () => ({ ProductGrid: () => null }))
jest.mock('@/features/cart/cart-add-to-cart', () => ({ AddToCart: () => null }))
jest.mock('@/components/ui/pagination-wrapper', () => ({
  PaginationWrapper: () => null,
}))
let mockSearch = { isLoading: false, total: 7 }
jest.mock('@/features/searchResults/hooks/use-product-search', () => ({
  useProductSearch: (query: string) => ({
    results: { products: [], facets: [], total: mockSearch.total },
    resultsQuery: query,
    isLoading: mockSearch.isLoading,
    isError: false,
    retry: jest.fn(),
  }),
}))

beforeAll(stubObservers)
beforeEach(() => mockToolbar.mockClear())

const COUNT = 'productCollection.filters.resultCount'

const toolbar = (total?: number, resultsKey?: string) => (
  <ProductCollectionToolbar
    listing='category'
    currentSort={SORT_OPTIONS.NEWEST}
    priceRange={{
      minPriceInCents: 1200,
      maxPriceInCents: 5000,
      currency: 'EUR',
      fractionDigits: 2,
    }}
    total={total}
    resultsKey={resultsKey}
  />
)

const exposed = (element: HTMLElement) =>
  element.closest('[aria-hidden="true"]') === null

const lastToolbarProps = () =>
  mockToolbar.mock.lastCall?.[0] as Record<string, unknown>

const category = (
  props: Partial<Parameters<typeof ProductCollectionContent>[0]>
) => (
  <ProductCollectionContent
    products={[]}
    currentSort={SORT_OPTIONS.NEWEST}
    currentPage={1}
    total={24}
    totalPages={1}
    locale='en'
    {...props}
  />
)

describe('the count a filter leaves', () => {
  it('is said from an aria-live status the toolbar renders before it changes', () => {
    const { rerender } = render(toolbar(24))
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status).toHaveTextContent(`${COUNT} 24`)
    rerender(toolbar(3))
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent(`${COUNT} 3`)
    rerender(toolbar(0))
    expect(status).toHaveTextContent(`${COUNT} 0`)
  })

  it('says nothing while the count is not known', () => {
    render(toolbar())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('is said again when a newly filtered list leaves the count as it was', () => {
    const { rerender } = render(toolbar(24, 'unfiltered'))
    const said = () => screen.getByRole('status').firstElementChild
    const before = said()
    rerender(toolbar(24, 'unfiltered'))
    expect(said()).toBe(before)
    rerender(toolbar(24, 'on sale'))
    expect(said()).not.toBe(before)
    expect(said()).toHaveTextContent(`${COUNT} 24`)
  })

  it('stays heard while the filter drawer hides the page, and is said once', () => {
    render(toolbar(7))
    const status = screen.getByRole('status')
    fireEvent.click(
      screen.getByRole('button', {
        name: /productCollection.topbar.allFilters/,
      })
    )
    const drawer = screen.getByRole('dialog')
    expect(exposed(status)).toBe(true)
    expect(within(drawer).queryByRole('status')).toBeNull()
  })

  it('reaches the toolbar from the category page, keyed by the filters it was listed with', () => {
    const { rerender } = render(category({}))
    expect(lastToolbarProps()).toEqual(expect.objectContaining({ total: 24 }))
    const unfiltered = lastToolbarProps().resultsKey
    rerender(category({ total: 24, saleOnly: true }))
    const onSale = lastToolbarProps().resultsKey
    expect(onSale).not.toBe(unfiltered)
    // Another page of the same list is no new count
    rerender(category({ total: 24, saleOnly: true, currentPage: 2 }))
    expect(lastToolbarProps().resultsKey).toBe(onSale)
    const keys = new Set([unfiltered, onSale])
    for (const filtered of [
      { currentFilters: { size: ['M'] } },
      { currentFilters: { size: ['M', 'L'] } },
      { currentPriceMin: 1200 },
      { currentPriceMax: 5000 },
      { currentSort: SORT_OPTIONS.PRICE_ASC },
    ]) {
      rerender(category({ total: 24, ...filtered }))
      keys.add(lastToolbarProps().resultsKey)
    }
    expect(keys.size).toBe(7)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('reaches the toolbar from the search page once the search answered, none while it loads', () => {
    mockSearch = { isLoading: false, total: 7 }
    const { rerender } = render(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )
    expect(lastToolbarProps()).toEqual(expect.objectContaining({ total: 7 }))
    mockSearch = { isLoading: true, total: 7 }
    rerender(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )
    expect(lastToolbarProps().total).toBeUndefined()
  })
})
