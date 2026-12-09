import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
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

jest.mock(
  '@/features/productCollection/product-collection-toolbar-wrapper',
  () => ({ ProductCollectionToolbarWrapper: () => null })
)
jest.mock('@/features/productCollection/active-filters', () => ({
  ActiveFilters: () => null,
}))
jest.mock('@/components/ui/pagination-wrapper', () => ({
  PaginationWrapper: () => null,
}))
jest.mock('@/features/productCollection/use-filter-params', () => ({
  useFilterState: () => ({
    currentSort: undefined,
    saleOnly: false,
    priceMin: undefined,
    priceMax: undefined,
    currentFilters: {},
  }),
}))
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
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

let mockProducts: typeof products = products
// The query the mocked results answer; undefined: the one searched
let mockResultsQuery: string | undefined

jest.mock('../hooks/use-product-search', () => ({
  useProductSearch: (query: string) => ({
    results: { products: mockProducts, facets: [], total: mockProducts.length },
    resultsQuery: mockResultsQuery ?? query,
    isLoading: false,
  }),
}))

describe('SearchResultsContent', () => {
  beforeEach(() => {
    mockAddToCart.mockClear()
    mockProducts = products
    mockResultsQuery = undefined
  })

  it('passes variantId and variantCount of each product to AddToCart', () => {
    render(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )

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

  it('offers a link home when the search finds nothing', () => {
    mockProducts = []
    render(
      <SearchResultsContent
        locale='en'
        query='zzz'
      />
    )

    expect(screen.getByText('searchResults.emptyTitle')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'searchResults.emptyCta' })
    ).toHaveAttribute('href', '/')
  })

  it('shows no count or products of another term while the new one loads', () => {
    mockResultsQuery = 'shirt'
    render(
      <SearchResultsContent
        locale='en'
        query='trousers'
      />
    )

    expect(
      screen.queryByText(/searchResults\.articles/)
    ).not.toBeInTheDocument()
    expect(mockAddToCart).not.toHaveBeenCalled()
    expect(
      screen.queryByText('searchResults.emptyTitle')
    ).not.toBeInTheDocument()
  })
})
