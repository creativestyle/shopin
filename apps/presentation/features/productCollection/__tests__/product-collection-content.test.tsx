import { render } from '@testing-library/react'
import { SORT_OPTIONS } from '@config/constants'
import { ProductCollectionContent } from '../product-collection-content'
import { ProductCollectionToolbarWrapper } from '../product-collection-toolbar-wrapper'

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('../product-collection-toolbar-wrapper', () => ({
  ProductCollectionToolbarWrapper: jest.fn(() => null),
}))
jest.mock('../components/active-filters', () => ({ ActiveFilters: () => null }))

it("hands the shop's sorts to the toolbar", () => {
  const sortOptions = [SORT_OPTIONS.NEWEST, SORT_OPTIONS.PRICE_ASC]
  render(
    <ProductCollectionContent
      products={[]}
      currentSort={SORT_OPTIONS.NEWEST}
      sortOptions={sortOptions}
      currentPage={1}
      totalPages={1}
      locale='en-US'
    />
  )

  expect(
    jest.mocked(ProductCollectionToolbarWrapper).mock.lastCall?.[0]
  ).toEqual(expect.objectContaining({ sortOptions }))
})
