import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { PageContent } from '@/components/layout/page-shell'
import { LISTING_HEADING_ID } from '@/features/productCollection/listing-heading'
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
type MockPaginationProps = { currentPage: number; totalPages: number }
const mockPagination = jest.fn((_props: MockPaginationProps) => undefined)
const mockGoToPage = jest.fn()
jest.mock('@/components/ui/pagination-wrapper', () => {
  const { Pagination } = jest.requireActual<
    typeof import('@/components/ui/pagination')
  >('@/components/ui/pagination')
  return {
    PaginationWrapper: (props: MockPaginationProps) => {
      mockPagination(props)
      return (
        <Pagination
          {...props}
          onPaginationChange={mockGoToPage}
        />
      )
    },
  }
})
let mockSearchParams = new URLSearchParams()
jest.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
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
let mockTotal: number | undefined
let mockMaxPageableResults: number | undefined
/** The query the results answer; the rendered one when unset. */
let mockResultsQuery: string | undefined
let mockIsCurrent = true
let mockIsLoading = false
let mockIsError = false
const mockRetry = jest.fn()

let mockSearchOptions: Record<string, unknown> | undefined

jest.mock('../hooks/use-product-search', () => ({
  useProductSearch: (query: string, options: Record<string, unknown>) => {
    mockSearchOptions = options
    return {
      results: {
        products: mockProducts,
        facets: [],
        total: mockTotal ?? mockProducts.length,
        maxPageableResults: mockMaxPageableResults,
      },
      resultsQuery: mockResultsQuery ?? query,
      isCurrent: mockIsCurrent,
      isLoading: mockIsLoading,
      isError: mockIsError,
      retry: mockRetry,
    }
  },
}))

describe('SearchResultsContent', () => {
  beforeEach(() => {
    mockAddToCart.mockClear()
    mockRetry.mockClear()
    mockProducts = products
    mockTotal = undefined
    mockMaxPageableResults = undefined
    mockSearchParams = new URLSearchParams()
    mockGoToPage.mockClear()
    mockResultsQuery = undefined
    mockIsCurrent = true
    mockIsLoading = false
    mockIsError = false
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

  it('lets its heading take focus once no filter chip is left', () => {
    render(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )

    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading).toHaveAttribute('id', LISTING_HEADING_ID)
    expect(heading).toHaveAttribute('tabindex', '-1')
  })

  it("names the result count in the heading only once the results answer the URL's filters", () => {
    const { rerender } = render(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading).toHaveAccessibleName(/\(2 searchResults\.articles\)/)

    mockIsCurrent = false
    mockIsLoading = true
    rerender(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )
    expect(heading).toHaveTextContent('(2 searchResults.articles)')
    expect(heading).not.toHaveAccessibleName(/searchResults\.articles/)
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

  it("shows the loading message and no count or products of another term until the new term's results arrive", () => {
    mockResultsQuery = 'shirt'
    render(
      <SearchResultsContent
        locale='en'
        query='trousers'
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'searchResults.loading'
    )
    expect(
      screen.queryByText(/searchResults\.articles/)
    ).not.toBeInTheDocument()
    expect(mockAddToCart).not.toHaveBeenCalled()
  })

  it("keeps the term's results while its filters, sort or page load", () => {
    mockIsLoading = true
    render(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )

    expect(mockAddToCart).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('says the results could not be loaded and searches again on retry', () => {
    mockIsError = true
    render(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('searchResults.loadError')
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText('searchResults.loading')).not.toBeInTheDocument()
    expect(mockAddToCart).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'searchResults.retry' }))
    expect(mockRetry).toHaveBeenCalledTimes(1)
  })

  it('moves focus to the main content when a retry removes the button', () => {
    mockIsError = true
    mockRetry.mockImplementationOnce(() => {
      mockIsError = false
    })
    const page = () => (
      <PageContent>
        <SearchResultsContent
          locale='en'
          query='shirt'
        />
      </PageContent>
    )
    const { rerender } = render(page())
    const button = screen.getByRole('button', { name: 'searchResults.retry' })
    button.focus()
    fireEvent.click(button)
    rerender(page())

    expect(button).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it.each([
    ['the first 10,000 results', 10_000, 417],
    ['the first 1,000 results', 1_000, 42],
    ['every result', undefined, 2084],
  ])(
    'offers the pages of %s when the search serves those, and shows a later page as the last one',
    (_served, maxPageableResults, lastPage) => {
      mockTotal = 50_000
      mockMaxPageableResults = maxPageableResults
      mockSearchParams = new URLSearchParams('page=3000')

      render(
        <SearchResultsContent
          locale='en'
          query='shirt'
        />
      )

      expect(mockPagination).toHaveBeenLastCalledWith(
        expect.objectContaining({ currentPage: lastPage, totalPages: lastPage })
      )
      fireEvent.click(
        screen.getByRole('button', { name: 'pagination.previousPage' })
      )
      expect(mockGoToPage).toHaveBeenCalledWith(lastPage - 1)
    }
  )

  it.each(['page=2&page=2', 'page=', 'page=abc', 'page=-3', 'page=1.5'])(
    'searches the first page for "%s"',
    (query) => {
      mockSearchParams = new URLSearchParams(query)
      render(
        <SearchResultsContent
          locale='en'
          query='shirt'
        />
      )

      expect(mockSearchOptions).toEqual(expect.objectContaining({ page: 1 }))
    }
  )

  it('searches with the default sort and no sale, price or filter refinement for repeated values', () => {
    mockSearchParams = new URLSearchParams(
      'sort=price-asc&sort=price-asc&saleOnly=true&saleOnly=true&priceMin=1&priceMin=1&priceMax=9&priceMax=9&filters=%7B%7D&filters=%7B%7D'
    )
    render(
      <SearchResultsContent
        locale='en'
        query='shirt'
      />
    )

    expect(mockSearchOptions).toEqual({
      limit: expect.any(Number),
      page: 1,
      sort: 'best-match',
      saleOnly: undefined,
      priceMin: undefined,
      priceMax: undefined,
      filters: undefined,
    })
  })
})
