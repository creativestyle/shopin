import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AnchorHTMLAttributes } from 'react'
import { MIN_SEARCH_QUERY_LENGTH } from '@config/constants'
import { SearchPopup } from '../search-popup'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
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
// The hook keeps the previous answer after a failure: only `isError` says the shown query failed
let mockSearchFailed = false
jest.mock('@/features/searchResults/use-product-search', () => ({
  useProductSearch: (query: string) => ({
    results:
      query.length >= MIN_SEARCH_QUERY_LENGTH
        ? {
            suggestions: ['shirt', 'shirt red'],
            products: [
              { id: '1', slug: 'blue-shirt', name: 'Blue Shirt' },
              { id: '2', slug: 'red-shirt', name: 'Red Shirt' },
            ],
            facets: [],
            total: 2,
          }
        : null,
    isLoading: false,
    isError: mockSearchFailed,
  }),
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

describe('SearchPopup when the search fails', () => {
  afterEach(() => {
    mockSearchFailed = false
  })

  it("says search is not available instead of the previous query's products", async () => {
    mockSearchFailed = true
    await openWithQuery()

    expect(screen.getByRole('status')).toHaveTextContent(
      'common.searchUnavailable'
    )
    expect(
      screen.queryByRole('link', { name: 'Blue Shirt' })
    ).not.toBeInTheDocument()
    expect(screen.queryByText('common.suggestions')).not.toBeInTheDocument()
  })
})
