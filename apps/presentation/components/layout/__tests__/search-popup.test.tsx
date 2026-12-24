import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type AnchorHTMLAttributes } from 'react'
import {
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
} from '@config/constants'
import { createPendingNavigation } from '@/test-utils/pending-navigation'
import { SearchPopup } from '../search-popup'

let mockNavigation = createPendingNavigation('/')
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: (url: string) => mockNavigation.push(url) }),
}))
jest.mock('@/components/ui/logo', () => ({ Logo: () => null }))
jest.mock('@/components/ui/product-card', () => ({
  ProductCard: ({
    data,
    locale: _locale,
    imageClassName: _imageClassName,
    ...props
  }: {
    data: { slug: string; name: string }
    locale: string
    imageClassName: string
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a
      href={`/p/${data.slug}`}
      aria-label={data.name}
      {...props}
    />
  ),
}))
// The hook keeps its last answer, tagged with its term, until a new one lands
let mockAnswerQuery: string | null = null // null: the answer is for the field
let mockSearchLoading = false
let mockSearchFailed = false
let mockNoMatch = false
const mockRetry = jest.fn()
const mockSearchedTerms: string[] = []
afterEach(() => {
  mockSearchedTerms.length = 0
  mockAnswerQuery = null
  mockSearchLoading = false
  mockSearchFailed = false
  mockNoMatch = false
  mockRetry.mockClear()
  jest.restoreAllMocks()
})
jest.mock('@/features/searchResults/use-product-search', () => ({
  useProductSearch: (query: string) => {
    mockSearchedTerms.push(query)
    return {
      results:
        query.length < MIN_SEARCH_QUERY_LENGTH
          ? null
          : mockNoMatch
            ? { suggestions: [], products: [], total: 0 }
            : {
                suggestions: ['shirt', 'shirt red'],
                products: [
                  { id: '1', slug: 'blue-shirt', name: 'Blue Shirt' },
                  { id: '2', slug: 'red-shirt', name: 'Red Shirt' },
                ],
                facets: [],
                total: 2,
              },
      resultsQuery: mockAnswerQuery ?? query,
      isLoading: mockSearchLoading,
      isError: mockSearchFailed,
      retry: mockRetry,
    }
  },
}))

// The bold match span splits the accessible name, so match the text content
const suggestion = (word: string) =>
  screen.getByRole('button', {
    name: (_, element) => element.textContent === word,
  })

async function openWithQuery() {
  const user = userEvent.setup()
  const onOpenChange = jest.fn()
  render(
    <SearchPopup
      open
      onOpenChange={onOpenChange}
    />
  )
  const input = screen.getByRole('textbox', {
    name: 'common.searchPlaceholder',
  })
  await user.type(input, 'shirt'.slice(0, MIN_SEARCH_QUERY_LENGTH))
  return { user, input, onOpenChange }
}

describe('SearchPopup keyboard navigation', () => {
  it('focuses the input when it opens', () => {
    render(
      <SearchPopup
        open
        onOpenChange={jest.fn()}
      />
    )

    expect(
      screen.getByRole('textbox', { name: 'common.searchPlaceholder' })
    ).toHaveFocus()
  })

  it('moves focus down through suggestions and products with ArrowDown', async () => {
    const { user } = await openWithQuery()

    await user.keyboard('{ArrowDown}')
    expect(suggestion('shirt')).toHaveFocus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(screen.getByRole('link', { name: 'Blue Shirt' })).toHaveFocus()
  })

  it('stops at the last product', async () => {
    const { user } = await openWithQuery()

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(screen.getByRole('link', { name: 'Red Shirt' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: 'Red Shirt' })).toHaveFocus()
  })

  it('moves focus back up to the input with ArrowUp', async () => {
    const { user, input } = await openWithQuery()

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}')
    expect(suggestion('shirt')).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(input).toHaveFocus()
  })

  it('keeps ArrowUp in the input when nothing is focused below it', async () => {
    const { user, input } = await openWithQuery()

    await user.keyboard('{ArrowUp}')
    expect(input).toHaveFocus()
  })

  it('leaves arrow keys alone on other controls of the results', async () => {
    const { user } = await openWithQuery()
    const showAll = screen.getByRole('link', { name: 'common.showAllResults' })

    showAll.focus()
    await user.keyboard('{ArrowDown}')
    expect(showAll).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(showAll).toHaveFocus()
  })

  it('does not intercept Tab', async () => {
    const { input } = await openWithQuery()

    expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true)
  })

  it('still closes on Escape', async () => {
    const { user, onOpenChange } = await openWithQuery()

    await user.keyboard('{ArrowDown}{Escape}')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('sends letters typed on an option back to the input', async () => {
    const { user, input } = await openWithQuery()

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}r')
    expect(input).toHaveFocus()
    expect(input).toHaveValue('shir')
  })

  it('sends Backspace on an option back to the input', async () => {
    const { user, input } = await openWithQuery()

    await user.keyboard('{ArrowDown}{Backspace}')
    expect(input).toHaveFocus()
    expect(input).toHaveValue('sh')
  })

  it('keeps Space activating a focused suggestion', async () => {
    const { user, input } = await openWithQuery()

    await user.keyboard('{ArrowDown}{ArrowDown} ')
    expect(input).toHaveValue('shirt red')
  })

  it('describes the arrow keys and points the input at its results', async () => {
    const { input } = await openWithQuery()

    expect(input).toHaveAccessibleDescription('common.searchKeyboardHint')
    expect(
      document.getElementById(input.getAttribute('aria-controls') ?? '')
    ).toContainElement(screen.getByRole('link', { name: 'Blue Shirt' }))
  })

  it('puts a picked suggestion into the input and focuses it', async () => {
    const { user, input } = await openWithQuery()

    await user.click(suggestion('shirt red'))
    expect(input).toHaveValue('shirt red')
    expect(input).toHaveFocus()
  })
})

describe('SearchPopup status region', () => {
  it('exists empty before the first term and then holds the loading text', async () => {
    mockSearchLoading = true
    const user = userEvent.setup()
    render(
      <SearchPopup
        open
        onOpenChange={jest.fn()}
      />
    )
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()

    await user.type(screen.getByRole('textbox'), 'shi')
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent('common.loading')
  })

  it('announces the product count once the answer for the term has landed', async () => {
    // The shared next-intl mock drops values: show the count after the key
    const intl = jest.requireMock<{
      useTranslations: (ns: string) => (key: string) => string
    }>('next-intl')
    const translations = intl.useTranslations
    jest.spyOn(intl, 'useTranslations').mockImplementation((ns) => {
      const t = translations(ns)
      return Object.assign(
        (key: string, values?: { count?: number }) =>
          `${t(key)} ${values?.count ?? ''}`,
        t
      )
    })
    render(
      <SearchPopup
        open
        onOpenChange={jest.fn()}
      />
    )
    const status = screen.getByRole('status')

    await userEvent.type(screen.getByRole('textbox'), 'shi')
    expect(status).toHaveTextContent('searchResults.productsFound 2')
  })

  it('announces no results once the answer for the term has none', async () => {
    mockNoMatch = true
    render(
      <SearchPopup
        open
        onOpenChange={jest.fn()}
      />
    )
    const status = screen.getByRole('status')

    await userEvent.type(screen.getByRole('textbox'), 'shi')
    expect(status).toHaveTextContent('common.noSearchProducts')
  })
})

describe('SearchPopup opening the results page', () => {
  /** The popup in a header that closes it, under a router whose results page loads until it arrives. */
  async function typeInOpenPopup(text: string) {
    mockNavigation = createPendingNavigation('/')
    function Header() {
      const [open, setOpen] = useState(true)
      return (
        <SearchPopup
          open={open}
          onOpenChange={setOpen}
        />
      )
    }
    render(<Header />, { wrapper: mockNavigation.wrapper })
    const input = screen.getByRole('textbox', {
      name: 'common.searchPlaceholder',
    })
    await userEvent.type(input, text)
    return input
  }

  it('searches, links and opens the term without its surrounding spaces, as the results page reads it', async () => {
    const input = await typeInOpenPopup('  shi ')

    expect(mockSearchedTerms.at(-1)).toBe('shi')
    expect(
      screen.getByRole('link', { name: 'common.showAllResults' })
    ).toHaveAttribute('href', '/search?q=shi')
    await act(async () => {
      fireEvent.submit(input.closest('form')!)
    })
    expect(mockNavigation.push).toHaveBeenCalledWith('/search?q=shi')
  })

  it('stays open with its loading status, focus in the field, until the results page is in, then closes without fading', async () => {
    const input = await typeInOpenPopup('shirt')

    await act(async () => {
      fireEvent.submit(input.closest('form')!)
    })

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('common.loading')
    expect(input).toHaveFocus()
    expect(screen.getByRole('dialog').className).not.toMatch(/fade-out/)

    await mockNavigation.arrive()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens "Show all results" the same way, a plain click staying in the popup until the page is in', async () => {
    await typeInOpenPopup('shirt')

    await mockNavigation.click(
      screen.getByRole('link', { name: 'common.showAllResults' })
    )

    expect(mockNavigation.push).toHaveBeenCalledWith('/search?q=shirt')
    expect(screen.getByRole('status')).toHaveTextContent('common.loading')
    await mockNavigation.arrive()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('SearchPopup with a term over the allowed length', () => {
  async function pasteTerm(length: number) {
    const user = userEvent.setup()
    render(
      <SearchPopup
        open
        onOpenChange={jest.fn()}
      />
    )
    const status = screen.getByRole('status')
    await user.click(screen.getByRole('textbox'))
    await user.paste('s'.repeat(length))
    return status
  }

  it('says the term is too long and sends no search for it', async () => {
    const status = await pasteTerm(MAX_SEARCH_QUERY_LENGTH + 1)

    expect(status).toHaveTextContent('searchResults.errors.queryMaxLength')
    expect(status).not.toHaveTextContent('common.loading')
    expect(mockSearchedTerms.at(-1)).toBe('')
    expect(
      screen.queryByRole('button', { name: 'searchResults.retry' })
    ).not.toBeInTheDocument()
  })

  it('searches a term of exactly the allowed length', async () => {
    const status = await pasteTerm(MAX_SEARCH_QUERY_LENGTH)

    expect(status).not.toHaveTextContent('searchResults.errors.queryMaxLength')
    expect(mockSearchedTerms.at(-1)).toHaveLength(MAX_SEARCH_QUERY_LENGTH)
  })
})

describe('SearchPopup when the answer is for another term', () => {
  it("says the results could not be loaded instead of the previous query's products", async () => {
    mockSearchFailed = true
    await openWithQuery()

    expect(screen.getByRole('status')).toHaveTextContent(
      'searchResults.loadError'
    )
    expect(
      screen.queryByRole('link', { name: 'Blue Shirt' })
    ).not.toBeInTheDocument()
    expect(screen.queryByText('common.suggestions')).not.toBeInTheDocument()
  })

  it("does not show the first term's results while the second term's answer is slower", async () => {
    mockAnswerQuery = 'shi'
    const { user } = await openWithQuery()
    expect(screen.getByRole('link', { name: 'Blue Shirt' })).toBeInTheDocument()
    await user.keyboard('r')

    expect(
      screen.queryByRole('link', { name: 'Blue Shirt' })
    ).not.toBeInTheDocument()
    expect(screen.queryByText('common.suggestions')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('common.loading')
    expect(
      screen.queryByRole('button', { name: 'searchResults.retry' })
    ).not.toBeInTheDocument()
  })

  it('shows loading without a retry while a failed term is asked again', async () => {
    mockSearchFailed = true
    mockSearchLoading = true
    await openWithQuery()

    expect(screen.getByRole('status')).toHaveTextContent('common.loading')
    expect(
      screen.queryByRole('button', { name: 'searchResults.retry' })
    ).not.toBeInTheDocument()
  })

  it("offers a retry when the second term's request fails", async () => {
    mockAnswerQuery = 'shi'
    const { user, input } = await openWithQuery()
    expect(screen.getByRole('link', { name: 'Blue Shirt' })).toBeInTheDocument()
    mockSearchFailed = true
    await user.keyboard('r')

    expect(screen.getByRole('status')).toHaveTextContent(
      'searchResults.loadError'
    )
    expect(
      screen.queryByRole('link', { name: 'Blue Shirt' })
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'searchResults.retry' })
    )
    expect(mockRetry).toHaveBeenCalledTimes(1)
    expect(input).toHaveFocus()
  })

  it('points the input at its results only while they are shown', async () => {
    mockSearchFailed = true
    const { user, input } = await openWithQuery()
    expect(input).not.toHaveAttribute('aria-controls')

    mockSearchFailed = false
    await user.keyboard('r')
    const resultsId = input.getAttribute('aria-controls') ?? ''
    expect(resultsId).not.toBe('')
    expect(document.getElementById(resultsId)).toBeInTheDocument()
  })
})
