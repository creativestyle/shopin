import { render, screen } from '@testing-library/react'
import { SORT_OPTIONS } from '@config/constants'
import { ProductCollectionPage } from '../product-collection-page'
import { getProductCollectionPage } from '../get-product-collection-page'
import { LISTING_HEADING_ID } from '../listing-heading'

jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(
    async (namespace: string) => (key: string) => `${namespace}.${key}`
  ),
}))
jest.mock('../get-product-collection-page', () => ({
  getProductCollectionPage: jest.fn(),
}))
jest.mock('../product-collection-content', () => ({
  ProductCollectionContent: () => null,
}))
jest.mock('@/components/ui/breadcrumbs', () => ({ Breadcrumbs: () => null }))
jest.mock('@/lib/request-context/site', () => ({
  tryGetSiteBaseUrl: () => undefined,
}))

describe('ProductCollectionPage', () => {
  it('lets its heading take focus once no filter chip is left', async () => {
    jest.mocked(getProductCollectionPage).mockResolvedValue({
      breadcrumb: [],
      productList: [],
      total: 0,
      categoryName: 'Shirts',
    })

    render(
      await ProductCollectionPage({
        slug: 'shirts',
        locale: 'en',
        page: 1,
        sort: SORT_OPTIONS.NEWEST,
      })
    )

    const heading = screen.getByRole('heading', { level: 1, name: 'Shirts' })
    expect(heading).toHaveAttribute('id', LISTING_HEADING_ID)
    expect(heading).toHaveAttribute('tabindex', '-1')
  })
})
