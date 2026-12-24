import { render, screen } from '@testing-library/react'
import {
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
  SORT_OPTIONS,
} from '@config/constants'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'
import type { PlpSearchParams } from '@/features/productCollection/parse-search-params'
import { LISTING_HEADING_ID } from '@/features/productCollection/listing-heading'
import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { SearchResultsPage } from '../search-results-page'

const { createTranslator } =
  jest.requireActual<typeof import('next-intl')>('next-intl')
const MESSAGES = { en: enUS, de: deDE }
let mockLocale: keyof typeof MESSAGES = 'en'
jest.mock('next-intl/server', () => ({
  getTranslations: (namespace: string) =>
    Promise.resolve(
      createTranslator({
        locale: mockLocale,
        messages: MESSAGES[mockLocale],
        namespace: namespace as never,
      })
    ),
}))
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}))
jest.mock('@/components/ui/breadcrumbs', () => ({ Breadcrumbs: () => null }))

const mockGetSearchResults = jest.fn()
jest.mock('../get-search-results', () => ({
  getSearchResults: (...args: unknown[]) => mockGetSearchResults(...args),
}))
const mockContent = jest.fn((props: object) => {
  void props
  return <p>results</p>
})
jest.mock('../search-results-content', () => ({
  SearchResultsContent: (props: object) => mockContent(props),
}))

const LISTING: PlpSearchParams = {
  page: 2,
  sort: SORT_OPTIONS.PRICE_ASC,
  filters: { color: ['red'] },
  saleOnly: true,
  priceMin: 1000,
  priceMax: undefined,
}

const answer = (total: number) => ({ products: [], facets: [], total })

async function renderPage(query: string) {
  render(
    await SearchResultsPage({ locale: mockLocale, query, listing: LISTING })
  )
}

const heading = () => screen.getByRole('heading', { level: 1 })

describe('SearchResultsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockLocale = 'en'
  })

  it.each([
    ['en', 1, 'Your search results for: “jacket” (1 product)'],
    ['en', 24, 'Your search results for: “jacket” (24 products)'],
    ['de', 1, 'Deine Suchergebnisse für: “jacket” (1 Produkt)'],
    ['de', 24, 'Deine Suchergebnisse für: “jacket” (24 Produkte)'],
  ] as const)(
    'heads the %s page with the term and its %i results',
    async (locale, total, text) => {
      mockLocale = locale
      mockGetSearchResults.mockResolvedValue(answer(total))

      await renderPage('jacket')

      expect(heading()).toHaveTextContent(text)
    }
  )

  it("renders the results it read for the term and the URL's listing state, before any client code runs", async () => {
    const results = answer(24)
    mockGetSearchResults.mockResolvedValue(results)

    await renderPage('jacket')

    expect(mockGetSearchResults).toHaveBeenCalledWith('jacket', LISTING)
    expect(mockContent).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'jacket', results, listing: LISTING })
    )
    expect(screen.queryByText(/loading/i)).not.toBeInTheDocument()
  })

  it.each(['en', 'de'] as const)(
    'says in %s that a term over the allowed length is too long, and sends no search',
    async (locale) => {
      mockLocale = locale

      await renderPage('a'.repeat(MAX_SEARCH_QUERY_LENGTH + 1))

      expect(screen.getByRole('alert')).toHaveTextContent(
        createTranslator({
          locale,
          messages: MESSAGES[locale],
          namespace: 'searchResults',
        })('errors.queryMaxLength', { max: MAX_SEARCH_QUERY_LENGTH })
      )
      expect(screen.getByRole('alert')).toHaveTextContent(
        String(MAX_SEARCH_QUERY_LENGTH)
      )
      expect(mockGetSearchResults).not.toHaveBeenCalled()
      expect(mockContent).not.toHaveBeenCalled()
    }
  )

  it('heads the page with the listing heading, which takes focus once no applied filter is left', async () => {
    mockGetSearchResults.mockResolvedValue(answer(24))

    await renderPage('jacket')

    expect(heading()).toHaveAttribute('id', LISTING_HEADING_ID)
    expect(heading()).toHaveAttribute('tabindex', '-1')
  })

  it('breaks a long term anywhere, so the heading reflows at 320 px', async () => {
    const term = 'a'.repeat(MAX_SEARCH_QUERY_LENGTH)
    mockGetSearchResults.mockResolvedValue(answer(1))

    await renderPage(term)

    expect(heading()).toHaveTextContent(term)
    expect(heading()).toHaveClass('wrap-anywhere')
  })

  it('heads a refused term\'s page "Search", without the term, so its message shows on a phone\'s first screen', async () => {
    const term = 'a'.repeat(MAX_SEARCH_QUERY_LENGTH + 1)

    await renderPage(term)

    expect(heading()).toHaveTextContent(/^Search$/)
    expect(document.title).toBe('Search | SHOPin')
  })

  it('renders the title with the results, so the route announcer says the term when they arrive', async () => {
    mockGetSearchResults.mockResolvedValue(answer(24))

    await renderPage('jacket')

    expect(document.title).toBe('Search results for “jacket” | SHOPin')
  })

  it('searches a term of exactly the allowed length', async () => {
    mockGetSearchResults.mockResolvedValue(answer(1))

    await renderPage('a'.repeat(MAX_SEARCH_QUERY_LENGTH))

    expect(mockGetSearchResults).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says a term below the minimum length is too short, and sends no search', async () => {
    await renderPage('a'.repeat(MIN_SEARCH_QUERY_LENGTH - 1))

    expect(screen.getByRole('alert')).toHaveTextContent(
      enUS.searchResults.errors.queryMinLength
    )
    expect(mockGetSearchResults).not.toHaveBeenCalled()
  })

  it.each([
    ['is unreachable', new BffUnreachableError('http://bff', 'ECONNREFUSED')],
    ['answers 500', new Error('500 Internal Server Error (BFF GET /x)')],
    ['answers 503', new Error('503 Service Unavailable (BFF GET /x)')],
  ])(
    'says the results could not be loaded, with a retry and no empty result, when the search %s',
    async (_case, error) => {
      mockGetSearchResults.mockRejectedValue(error)

      await renderPage('jacket')

      expect(screen.getByRole('alert')).toHaveTextContent(
        enUS.searchResults.loadError
      )
      expect(
        screen.getByRole('button', { name: 'common.retry' })
      ).toBeInTheDocument()
      expect(mockContent).not.toHaveBeenCalled()
      expect(heading()).toHaveTextContent('“jacket”')
      expect(heading()).not.toHaveTextContent('(')
    }
  )

  it('asks the shopper to wait when the search is rate-limited', async () => {
    mockGetSearchResults.mockRejectedValue(new RateLimitError())

    await renderPage('jacket')

    expect(screen.getByRole('alert')).toHaveTextContent(
      enUS.common.errors.tooManyRequests
    )
    expect(
      screen.getByRole('button', { name: 'common.retry' })
    ).toBeInTheDocument()
  })

  it('says the page could not be loaded, without a retry, when the search refuses the request', async () => {
    mockGetSearchResults.mockRejectedValue(
      new Error('400 Bad Request (BFF GET /x)')
    )

    await renderPage('jacket')

    expect(screen.getByRole('alert')).toHaveTextContent(
      enUS.common.errors.loadFailed
    )
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
