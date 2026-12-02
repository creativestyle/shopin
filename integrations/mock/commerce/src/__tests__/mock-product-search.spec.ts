import { ProductSearchService } from '../services'

function createService() {
  const mockApi = {
    getFaker: () => {
      throw new Error('a no-match term generates no products')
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
})
