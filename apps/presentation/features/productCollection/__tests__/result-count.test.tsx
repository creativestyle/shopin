import { fireEvent, render, screen, within } from '@testing-library/react'
import { SORT_OPTIONS } from '@config/constants'
import { stubObservers } from '@/test-utils/observers'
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

beforeAll(stubObservers)

const COUNT = 'productCollection.filters.resultCount'

const toolbar = (total?: number) => (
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
  />
)

const exposed = (element: HTMLElement) =>
  element.closest('[aria-hidden="true"]') === null

describe('the count a filter leaves', () => {
  it('is said from an aria-live status the toolbar renders before it changes', () => {
    const { rerender } = render(toolbar(24))
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status).toHaveTextContent(`${COUNT} 24`)
    rerender(toolbar(3))
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent(`${COUNT} 3`)
  })

  it('says nothing while the count is not known', () => {
    render(toolbar())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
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

  it('reaches the toolbar from the category page, which says no count of its own', () => {
    render(
      <ProductCollectionContent
        products={[]}
        currentSort={SORT_OPTIONS.NEWEST}
        currentPage={1}
        total={24}
        totalPages={1}
        locale='en'
      />
    )
    expect(mockToolbar).toHaveBeenLastCalledWith(
      expect.objectContaining({ total: 24 })
    )
    expect(screen.queryByRole('status')).toBeNull()
  })
})
