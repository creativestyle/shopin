import { ProductCollectionService } from '../product-collection/product-collection.service'
import {
  ITEMS_PER_PAGE,
  SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
} from '@config/constants'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'
import {
  BREAKER_FAILURES,
  CircuitBreaker,
} from '../../data-source/circuit-breaker'
import { portError } from '../../data-source/port-errors'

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
    bestSelling?: boolean
  }>
}

type Services = {
  productService: ProductServicePort
  productCollectionService: ProductCollectionServicePort
}

const ALL = SORT_OPTIONS_BY_LISTING.category
const WITHOUT_BEST_SELLING = ALL.filter(
  (option) => option !== SORT_OPTIONS.BEST_SELLING
)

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
      sortOptions: WITHOUT_BEST_SELLING,
    })
  })

  it.each([
    ['has sales counts', true, ALL],
    ['has no counts yet', false, WITHOUT_BEST_SELLING],
    ['counts no sales', undefined, WITHOUT_BEST_SELLING],
  ])(
    'best-selling on a commerce integration that %s',
    async (_name, bestSelling, sortOptions) => {
      const getProductCollection = jest.fn().mockResolvedValue({
        productList: [],
        breadcrumb: [],
        total: 0,
        bestSelling,
      })
      factory.getServices.mockReturnValue({
        productCollectionService: { getProductCollection },
      } as unknown as Services)

      const page = await service.getProductCollectionPage(
        'c1',
        1,
        ITEMS_PER_PAGE,
        SORT_OPTIONS.BEST_SELLING
      )

      expect(getProductCollection.mock.calls[0]?.[3]).toBe(
        SORT_OPTIONS.BEST_SELLING
      )
      expect(page.sortOptions).toEqual(sortOptions)
    }
  )

  it('lets category requests one after another open the breaker in an outage', async () => {
    const getProductCollection = jest
      .fn()
      .mockRejectedValue(portError('unavailable', new Error('platform')))
    // Any other call would be answered from memory, which the breaker takes for a platform that answers
    const collections = new Proxy(
      { getProductCollection },
      { get: (port, name) => Reflect.get(port, name) ?? (async () => true) }
    )
    const breaker = new CircuitBreaker('commerce "vendor"')
    const services = { productCollectionService: collections }
    factory.getServices.mockImplementation(
      breaker.guard({ getServices: () => services }, 'commerce')
        .getServices as never
    )
    const request = () => service.getProductCollectionPage('c1', 1, 24)

    for (let i = 0; i < BREAKER_FAILURES; i++) {
      await expect(request()).rejects.toThrow()
    }
    await expect(request()).rejects.toMatchObject({
      response: { code: 'commerce-unavailable' },
    })
    expect(getProductCollection).toHaveBeenCalledTimes(BREAKER_FAILURES)
  })
})
