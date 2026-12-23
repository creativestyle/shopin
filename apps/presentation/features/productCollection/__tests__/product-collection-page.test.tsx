import { render } from '@testing-library/react'
import {
  OPTIONAL_SORT_OPTIONS,
  SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
  type ListingSortOption,
} from '@config/constants'
import type { ProductCollectionPageResponse } from '@core/contracts/product-collection/product-collection-page'
import { ProductCollectionPage } from '../product-collection-page'
import { getProductCollectionPage } from '../get-product-collection-page'

type ContentProps = {
  sorts: readonly ListingSortOption[]
  currentSort: ListingSortOption
}
const mockContent = jest.fn((_props: ContentProps) => null)

jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(
    async (namespace: string) => (key: string) => `${namespace}.${key}`
  ),
}))
jest.mock('../get-product-collection-page', () => ({
  getProductCollectionPage: jest.fn(),
}))
jest.mock('../product-collection-content', () => ({
  ProductCollectionContent: (props: ContentProps) => mockContent(props),
}))
jest.mock('@/components/ui/breadcrumbs', () => ({ Breadcrumbs: () => null }))
jest.mock('@/lib/request-context/site', () => ({
  tryGetSiteBaseUrl: () => undefined,
}))

const { BEST_SELLING } = OPTIONAL_SORT_OPTIONS
const WITHOUT_BEST_SELLING = SORT_OPTIONS_BY_LISTING.category.filter(
  (sort) => sort !== BEST_SELLING
)

/** The sorts and the current sort the toolbar gets, for a response offering `sorts` and a URL asking for `sort` */
async function toolbarGets(
  sorts: ProductCollectionPageResponse['sorts'],
  sort: ListingSortOption
) {
  const response: ProductCollectionPageResponse = {
    breadcrumb: [],
    productList: [],
    total: 0,
    ...(sorts && { sorts }),
  }
  jest.mocked(getProductCollectionPage).mockResolvedValue(response)
  mockContent.mockClear()
  render(
    await ProductCollectionPage({
      slug: 'shoes',
      locale: 'en-US',
      page: 1,
      sort,
    })
  )
  const { sorts: offered, currentSort } = mockContent.mock.calls[0]![0]
  return { offered, currentSort }
}

describe('ProductCollectionPage sorting', () => {
  it('offers the sorts the BFF lists and keeps best-selling where it is one', async () => {
    expect(
      await toolbarGets([...SORT_OPTIONS_BY_LISTING.category], BEST_SELLING)
    ).toEqual({
      offered: SORT_OPTIONS_BY_LISTING.category,
      currentSort: BEST_SELLING,
    })
  })

  it('shows newest, the order the BFF listed by, for best-selling where it is not offered', async () => {
    expect(await toolbarGets(WITHOUT_BEST_SELLING, BEST_SELLING)).toEqual({
      offered: WITHOUT_BEST_SELLING,
      currentSort: SORT_OPTIONS.NEWEST,
    })
  })

  it('offers no optional sort when the BFF names none', async () => {
    expect(await toolbarGets(undefined, BEST_SELLING)).toEqual({
      offered: WITHOUT_BEST_SELLING,
      currentSort: SORT_OPTIONS.NEWEST,
    })
  })
})
