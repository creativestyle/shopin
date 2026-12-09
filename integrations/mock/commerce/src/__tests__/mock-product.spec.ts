import { NotFoundException } from '@nestjs/common'
import { ProductService } from '../services'

// faker is ESM-only, so the stub stops the service where it would start generating a product
function createService() {
  const mockApi = {
    getFaker: () => {
      throw new Error('generates a product')
    },
  }
  return new ProductService(
    mockApi as never,
    {
      getCurrentLanguage: () => 'en-US',
    } as never
  )
}

describe('mock ProductService', () => {
  it.each(['zzz-no-such-product', 'ZZZ'])(
    'finds no product for the reserved slug "%s"',
    async (slug) => {
      await expect(createService().getProduct(slug)).rejects.toBeInstanceOf(
        NotFoundException
      )
    }
  )

  it.each(['pizzza-oven', 'e2e-regular-product'])(
    'generates a product for "%s", which does not start with the reserved prefix',
    async (slug) => {
      await expect(createService().getProduct(slug)).rejects.toThrow(
        'generates a product'
      )
    }
  )
})
