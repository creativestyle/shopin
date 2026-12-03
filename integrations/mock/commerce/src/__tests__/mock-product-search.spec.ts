import { ProductSearchService } from '../services'

// faker is ESM-only, so the stub stops the service where it would start generating products
function createService() {
  const mockApi = {
    getFaker: () => {
      throw new Error('generates products')
    },
  }
  return new ProductSearchService(
    mockApi as never,
    {
      getCurrentLanguage: () => 'en-US',
    } as never
  )
}

describe('mock ProductSearchService', () => {
  it.each(['zzz-no-match', 'ZZZ', '  zzzqx '])(
    'finds nothing for the reserved term "%s"',
    async (query) => {
      await expect(createService().searchProducts({ query })).resolves.toEqual({
        products: [],
        facets: [],
        total: 0,
      })
    }
  )

  it.each(['pizzza', 'shirt'])(
    'generates products for "%s", which does not start with the reserved prefix',
    async (query) => {
      await expect(createService().searchProducts({ query })).rejects.toThrow(
        'generates products'
      )
    }
  )
})
