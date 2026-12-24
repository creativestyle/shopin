import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SORT_OPTIONS, SORT_OPTIONS_BY_LISTING } from '@config/constants'
import { stubObservers } from '@/test-utils/observers'
import { ProductCollectionToolbar } from '../product-collection-toolbar'

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { value?: string }) =>
    [key, values?.value].filter(Boolean).join(' '),
}))
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/c/women',
  useSearchParams: () => new URLSearchParams(),
}))
jest.mock('../filter-drawer', () => ({ FilterDrawer: () => null }))

beforeAll(() => {
  stubObservers()
  // jsdom has neither, and the select calls them when it opens
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.scrollIntoView ??= () => undefined
})

const WITHOUT_BEST_SELLING = SORT_OPTIONS_BY_LISTING.category.filter(
  (option) => option !== SORT_OPTIONS.BEST_SELLING
)

const menu = async () => {
  await userEvent.click(screen.getByRole('combobox'))
  return within(screen.getByRole('listbox'))
    .getAllByRole('option')
    .map((option) => option.textContent)
}

const labels = (options: readonly string[]) =>
  options.map((option) => `sorting.${option}`)

describe('ProductCollectionToolbar sort menu', () => {
  it('offers only the sorts the shop has', async () => {
    render(
      <ProductCollectionToolbar
        listing='category'
        currentSort={SORT_OPTIONS.PRICE_ASC}
        sortOptions={WITHOUT_BEST_SELLING}
      />
    )

    expect(screen.getByRole('combobox')).toHaveTextContent('sorting.price-asc')
    expect(await menu()).toEqual(labels(WITHOUT_BEST_SELLING))
  })

  it("shows a link's best-selling as chosen when the shop offers it", () => {
    render(
      <ProductCollectionToolbar
        listing='category'
        currentSort={SORT_OPTIONS.BEST_SELLING}
        sortOptions={[...SORT_OPTIONS_BY_LISTING.category]}
      />
    )

    expect(screen.getByRole('combobox')).toHaveTextContent(
      'sorting.best-selling'
    )
  })

  it('shows newest for a link to best-selling the shop does not offer', () => {
    render(
      <ProductCollectionToolbar
        listing='category'
        currentSort={SORT_OPTIONS.BEST_SELLING}
        sortOptions={WITHOUT_BEST_SELLING}
      />
    )

    expect(screen.getByRole('combobox')).toHaveAccessibleName(
      'topbar.sortByValue sorting.newest'
    )
  })

  it('offers no best-selling on search', async () => {
    render(
      <ProductCollectionToolbar
        listing='search'
        currentSort={SORT_OPTIONS.BEST_MATCH}
      />
    )

    const offered = await menu()
    expect(offered).toEqual(labels(SORT_OPTIONS_BY_LISTING.search))
    expect(offered).not.toContain('sorting.best-selling')
  })
})
