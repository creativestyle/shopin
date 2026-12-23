import { fireEvent, render, screen, within } from '@testing-library/react'
import { SORT_OPTIONS } from '@config/constants'
import { ProductCollectionToolbar } from '../product-collection-toolbar'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/c/shoes',
  useSearchParams: () => new URLSearchParams(),
}))

describe('ProductCollectionToolbar sorts', () => {
  it('lists exactly the sorts it is given, in their order, in a group named by its purpose', () => {
    render(
      <ProductCollectionToolbar
        listing='category'
        sorts={[SORT_OPTIONS.NEWEST, SORT_OPTIONS.NAME_DESC]}
        currentSort={SORT_OPTIONS.NEWEST}
        priceRange={{ minPriceInCents: 100, maxPriceInCents: 900 }}
      />
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: 'productCollection.topbar.allFilters',
      })
    )
    fireEvent.click(
      screen.getByRole('button', { name: /productCollection\.topbar\.sortBy/ })
    )

    const sorts = screen.getByRole('radiogroup', {
      name: 'productCollection.topbar.sortBy',
    })
    expect(
      within(sorts)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('value'))
    ).toEqual([SORT_OPTIONS.NEWEST, SORT_OPTIONS.NAME_DESC])
  })
})
