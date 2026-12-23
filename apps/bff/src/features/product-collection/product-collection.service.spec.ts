import { ProductCollectionService } from '../product-collection/product-collection.service'
import {
  ITEMS_PER_PAGE,
  OPTIONAL_SORT_OPTIONS,
  SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
} from '@config/constants'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'

interface ProductServicePort {
  getProduct: (
    k: string,
    variantId?: string
  ) => Promise<{
    product: unknown
    breadcrumb: unknown[]
  }>
}

interface ProductCollectionServicePort {
  sorts?: readonly string[]
  getProductCollection: (
    k: string,
    page: number,
    limit: number,
    sort: string,
    filters?: Filters,
    saleOnly?: boolean,
    priceMin?: number,
    priceMax?: number
  ) => Promise<{
    productList: unknown[]
    breadcrumb: unknown[]
    total: number
  }>
}

type Services = {
  productService: ProductServicePort
  productCollectionService: ProductCollectionServicePort
}

class MockDataSourceFactory {
  getServices = jest.fn<Services, []>()
}

describe('ProductCollectionService', () => {
  let service: ProductCollectionService
  let factory: MockDataSourceFactory

  beforeEach(() => {
    factory = new MockDataSourceFactory()
    service = new ProductCollectionService(factory as unknown as never)
  })

  it('getProductCollectionPage composes page response from product collection', async () => {
    const getProductCollection = jest.fn().mockResolvedValue({
      productList: [{ id: 'p1' }],
      breadcrumb: [{ label: 'Category', path: '/c/category' }],
      total: 100,
      seo: { metaDescription: 'Category description' },
    })
    factory.getServices.mockReturnValue({
      productService: {
        getProduct: async () => ({
          product: {},
          breadcrumb: [],
        }),
      },
      productCollectionService: {
        getProductCollection,
      },
    })
    const r = await service.getProductCollectionPage('c1', 1, ITEMS_PER_PAGE)
    expect(getProductCollection).toHaveBeenCalledWith(
      'c1',
      1,
      ITEMS_PER_PAGE,
      SORT_OPTIONS.NEWEST,
      undefined,
      false,
      undefined,
      undefined
    )
    expect(r).toStrictEqual({
      productList: [{ id: 'p1' }],
      breadcrumb: [{ label: 'Category', path: '/c/category' }],
      total: 100,
      facets: undefined,
      priceRange: undefined,
      categoryTree: undefined,
      currentCategoryId: undefined,
      categoryName: undefined,
      slugByLocale: undefined,
      seo: { metaDescription: 'Category description' },
      sorts: SORT_OPTIONS_BY_LISTING.category.filter(
        (sort) => sort !== OPTIONAL_SORT_OPTIONS.BEST_SELLING
      ),
    })
  })

  describe('best-selling', () => {
    const answer = { productList: [], breadcrumb: [], total: 0 }
    const listSorted = async (sorts?: readonly string[]) => {
      const getProductCollection = jest.fn().mockResolvedValue(answer)
      factory.getServices.mockReturnValue({
        productService: {} as ProductServicePort,
        productCollectionService: { sorts, getProductCollection },
      })
      const page = await service.getProductCollectionPage(
        'c1',
        1,
        ITEMS_PER_PAGE,
        OPTIONAL_SORT_OPTIONS.BEST_SELLING
      )
      return { page, handedOver: getProductCollection.mock.calls[0][3] }
    }

    it('is offered and handed over where the integration sorts by it', async () => {
      const { page, handedOver } = await listSorted([
        OPTIONAL_SORT_OPTIONS.BEST_SELLING,
      ])
      expect(handedOver).toBe(OPTIONAL_SORT_OPTIONS.BEST_SELLING)
      expect(page.sorts).toEqual(SORT_OPTIONS_BY_LISTING.category)
    })

    it('is neither offered nor handed over where it does not, which lists newest first', async () => {
      const { page, handedOver } = await listSorted()
      expect(handedOver).toBe(SORT_OPTIONS.NEWEST)
      expect(page.sorts).not.toContain(OPTIONAL_SORT_OPTIONS.BEST_SELLING)
    })
  })
})
