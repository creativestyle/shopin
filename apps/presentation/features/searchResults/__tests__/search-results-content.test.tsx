import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { SORT_OPTIONS } from '@config/constants'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { PlpSearchParams } from '@/features/productCollection/parse-search-params'
import { SearchResultsContent } from '../search-results-content'

const mockAddToCart = jest.fn((props: Record<string, unknown>) => (
  <button type='button'>{String(props.productId)}</button>
))

jest.mock('@/features/cart/cart-add-to-cart', () => ({
  AddToCart: (props: Record<string, unknown>) => mockAddToCart(props),
}))

jest.mock('@/components/ui/product-grid', () => ({
  ProductGrid: ({
    products,
    renderCardActions,
  }: {
    products: { id: string }[]
    renderCardActions: (product: { id: string }) => ReactNode
  }) => (
    <ul>
      {products.map((product) => (
        <li key={product.id}>{renderCardActions(product)}</li>
      ))}
    </ul>
  ),
}))

const mockToolbar = jest.fn((props: object) => {
  void props
  return null
})
jest.mock(
  '@/features/productCollection/product-collection-toolbar-wrapper',
  () => ({
    ProductCollectionToolbarWrapper: (props: object) => mockToolbar(props),
  })
)
jest.mock('@/features/productCollection/active-filters', () => ({
  ActiveFilters: () => null,
}))
let mockUrl = '/search?q=shirt'
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => new URL(mockUrl, 'http://shop.test').pathname,
  useSearchParams: () => new URL(mockUrl, 'http://shop.test').searchParams,
}))

const products = [
  {
    id: 'single',
    slug: 'single-product',
    name: 'Single Product',
    price: { regularPriceInCents: 1000, currency: 'USD' },
    image: { src: '/a.png', alt: 'Single Product' },
    variantId: '3',
    variantCount: 1,
  },
  {
    id: 'multi',
    slug: 'multi-product',
    name: 'Multi Product',
    price: { regularPriceInCents: 2000, currency: 'USD' },
    image: { src: '/b.png', alt: 'Multi Product' },
    variantId: '1',
    variantCount: 4,
  },
]

const UNFILTERED: PlpSearchParams = {
  page: 1,
  sort: SORT_OPTIONS.BEST_MATCH,
  filters: undefined,
  saleOnly: false,
  priceMin: undefined,
  priceMax: undefined,
}

function renderContent(
  results: Partial<ProductSearchResponse> = {},
  listing: Partial<PlpSearchParams> = {}
) {
  return render(
    <SearchResultsContent
      locale='en'
      query='shirt'
      results={{ products, facets: [], total: products.length, ...results }}
      listing={{ ...UNFILTERED, ...listing }}
    />
  )
}

describe('SearchResultsContent', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockUrl = '/search?q=shirt'
  })

  it('passes variantId and variantCount of each product to AddToCart', () => {
    renderContent()

    expect(mockAddToCart).toHaveBeenCalledTimes(2)
    expect(mockAddToCart).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: 'single',
        productSlug: 'single-product',
        productName: 'Single Product',
        variantId: '3',
        variantCount: 1,
      })
    )
    expect(mockAddToCart).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: 'multi',
        productSlug: 'multi-product',
        productName: 'Multi Product',
        variantId: '1',
        variantCount: 4,
      })
    )
  })

  it('shows the results it is given at once, with a count status but no loading message', () => {
    renderContent()

    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByText(/loading/i)).not.toBeInTheDocument()
  })

  it("gives the toolbar the URL's sort, filters and price range, and no count: the page says that itself", () => {
    mockUrl =
      '/search?q=shirt&sort=price-asc&filters={"color":["red"]}&saleOnly=true&priceMin=1000&priceMax=5000'
    renderContent({ total: 24 })

    expect(mockToolbar).toHaveBeenLastCalledWith(
      expect.objectContaining({
        listing: 'search',
        currentSort: SORT_OPTIONS.PRICE_ASC,
        currentFilters: { color: ['red'] },
        saleOnly: true,
        currentPriceMin: 1000,
        currentPriceMax: 5000,
      })
    )
    expect(mockToolbar).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ total: expect.anything() })
    )
  })

  it('offers a link home when the search finds nothing', () => {
    renderContent({ products: [], total: 0 })

    // Broken anywhere, so a long term reflows at 320 px
    expect(screen.getByText('searchResults.emptyTitle')).toHaveClass(
      'wrap-anywhere'
    )
    expect(
      screen.getByRole('link', { name: 'searchResults.emptyCta' })
    ).toHaveAttribute('href', '/')
  })

  it.each([
    ['a facet', { filters: { color: ['red'] } }],
    ['Sale only', { saleOnly: true }],
    ['a minimum price', { priceMin: 1000 }],
    ['a maximum price', { priceMax: 1000 }],
  ])(
    'says the filters leave nothing, not that the term found nothing, when %s leaves no product',
    (_filter, listing) => {
      renderContent({ products: [], total: 0 }, listing)

      expect(
        screen.getByText('productCollection.filters.noResultsTitle')
      ).toBeInTheDocument()
      expect(
        screen.queryByText('searchResults.emptyTitle')
      ).not.toBeInTheDocument()
    }
  )

  it.each([
    ['the first 10,000 results', 10_000, 417],
    ['the first 1,000 results', 1_000, 42],
    ['every result', undefined, 2084],
  ])(
    'offers the pages of %s when the search serves those, and shows a later page as the last one',
    (_served, maxPageableResults, lastPage) => {
      mockUrl = '/search?q=shirt&page=3000'
      renderContent({ total: 50_000, maxPageableResults }, { page: 3000 })

      expect(
        screen.getByText(`pagination.pageOf`, { exact: false })
      ).toBeInTheDocument()
      fireEvent.click(
        screen.getByRole('button', { name: 'pagination.previousPage' })
      )
      expect(mockPush).toHaveBeenCalledWith(
        `/search?q=shirt&page=${lastPage - 1}`
      )
    }
  )
})
