import { ProductCollectionService } from '../product-collection/product-collection.service'
import { ITEMS_PER_PAGE, SORT_OPTIONS } from '@config/constants'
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
    })
  })

  const listedWith = (response: object) => {
    const getProductCollection = jest.fn().mockResolvedValue({
      productList: [],
      breadcrumb: [],
      total: 0,
      ...response,
    })
    factory.getServices.mockReturnValue({
      productService: { getProduct: jest.fn() },
      productCollectionService: { getProductCollection },
    })
    return getProductCollection
  }

  it('hands the integration a minimum above the maximum swapped, and equal ones as they are', async () => {
    const getProductCollection = listedWith({})
    const list = (priceMin: number, priceMax: number) =>
      service.getProductCollectionPage(
        'c1',
        1,
        ITEMS_PER_PAGE,
        SORT_OPTIONS.NEWEST,
        undefined,
        false,
        priceMin,
        priceMax
      )

    await list(5000, 1200)
    expect(getProductCollection.mock.lastCall.slice(6)).toEqual([1200, 5000])
    await list(1200, 1200)
    expect(getProductCollection.mock.lastCall.slice(6)).toEqual([1200, 1200])
  })

  it('names facets that share a label apart', async () => {
    const facet = (name: string, label: string) => ({
      name,
      label,
      displayType: 'text',
      terms: [],
    })
    listedWith({
      facets: [
        facet('demo_scale', 'Scale'),
        facet('demo_scale_length', 'Scale'),
      ],
    })

    const { facets } = await service.getProductCollectionPage(
      'c1',
      1,
      ITEMS_PER_PAGE
    )

    expect(facets?.map((f) => f.label)).toEqual([
      'Scale (demo scale)',
      'Scale (demo scale length)',
    ])
  })
})
