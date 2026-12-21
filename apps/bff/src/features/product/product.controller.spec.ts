import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import { PRODUCT_STOCK_MAX_VARIANTS } from '@core/contracts/product/product-stock'
import { ProductController } from './product.controller'
import { ProductService } from './product.service'

describe('ProductController stock route', () => {
  let app: INestApplication
  const getProductStock = jest.fn()

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProductController],
      providers: [{ provide: ProductService, useValue: { getProductStock } }],
    }).compile()
    app = moduleRef.createNestApplication({ logger: false })
    await app.init()
  })

  afterAll(() => app.close())

  beforeEach(() => getProductStock.mockReset())

  it('answers the variants’ stock, never to be cached', async () => {
    getProductStock.mockResolvedValue({
      variants: [
        { id: '1', availableQuantity: 0, platformOnly: 'x' },
        { id: '2' },
      ],
    })

    const response = await request(app.getHttpServer())
      .get('/product/p1/stock')
      .query({ variantIds: '1,2,1' })
      .expect(200)

    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.body).toStrictEqual({
      variants: [{ id: '1', availableQuantity: 0 }, { id: '2' }],
    })
    expect(getProductStock).toHaveBeenCalledWith('p1', ['1', '2'])
  })

  it.each([
    ['no variant ids', {}],
    ['an empty variant id', { variantIds: '1,' }],
    [
      'too many variant ids',
      {
        variantIds: Array.from(
          { length: PRODUCT_STOCK_MAX_VARIANTS + 1 },
          (_, i) => String(i)
        ).join(','),
      },
    ],
  ])('refuses %s with 400', async (_, query) => {
    await request(app.getHttpServer())
      .get('/product/p1/stock')
      .query(query)
      .expect(400)
    expect(getProductStock).not.toHaveBeenCalled()
  })
})
