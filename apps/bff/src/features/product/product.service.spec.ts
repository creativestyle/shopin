import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import { ProductService } from '../product/product.service'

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
    limit: number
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

describe('ProductService', () => {
  let service: ProductService
  let factory: MockDataSourceFactory

  beforeEach(() => {
    factory = new MockDataSourceFactory()
    service = new ProductService(factory as unknown as never)
  })

  it('getProductPage composes page response from product', async () => {
    const getProduct = jest.fn().mockResolvedValue({
      product: { id: 'p1' },
      breadcrumb: [{ label: 'Home', path: '/' }],
      seo: { metaTitle: 'Product title' },
    })
    factory.getServices.mockReturnValue({
      productService: {
        getProduct,
      },
      productCollectionService: {
        getProductCollection: async () => ({
          productList: [],
          breadcrumb: [],
          total: 0,
        }),
      },
    })
    const r = await service.getProductPage('p1')
    expect(getProduct).toHaveBeenCalledWith('p1', undefined)
    expect(r).toStrictEqual({
      product: { id: 'p1' },
      breadcrumb: [{ label: 'Home', path: '/' }],
      seo: { metaTitle: 'Product title' },
    })
  })

  describe('getProductStock', () => {
    const withSaleStatus = (getSaleStatus: jest.Mock) =>
      factory.getServices.mockReturnValue({
        productService: { getSaleStatus },
      } as unknown as Services)

    it('reads each variant of the product and answers its stock, capped like the page', async () => {
      const getSaleStatus = jest
        .fn()
        .mockResolvedValue([
          { sold: true, availableQuantity: 0 },
          { sold: true, availableQuantity: CART_LINE_ITEM_MAX_QUANTITY + 1 },
          { sold: true },
        ])
      withSaleStatus(getSaleStatus)

      const stock = await service.getProductStock('p1', ['1', '2', '3'])

      expect(getSaleStatus).toHaveBeenCalledWith([
        { productId: 'p1', variantId: '1' },
        { productId: 'p1', variantId: '2' },
        { productId: 'p1', variantId: '3' },
      ])
      expect(stock).toStrictEqual({
        variants: [
          { id: '1', availableQuantity: 0 },
          { id: '2', availableQuantity: CART_LINE_ITEM_MAX_QUANTITY },
          { id: '3' },
        ],
      })
    })

    it('answers no stock for a variant that is no longer sold', async () => {
      withSaleStatus(jest.fn().mockResolvedValue([{ sold: false }]))

      await expect(service.getProductStock('p1', ['1'])).resolves.toStrictEqual(
        { variants: [{ id: '1', availableQuantity: 0 }] }
      )
    })
  })
})
