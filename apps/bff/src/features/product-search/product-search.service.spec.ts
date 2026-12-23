import type { ProductSearchService as CommerceProductSearch } from '@core/contracts/core/data-source-interfaces'
import type { DataSourceFactory } from '../../data-source/data-source.factory'
import { CommerceSearchAdapter } from '../../shop/commerce-search.adapter'
import { ProductSearchController } from './product-search.controller'
import { ProductSearchService } from './product-search.service'

/** The search response of a shop that searches with its commerce integration, which answers `maxPageableResults` */
const searchResponse = (maxPageableResults?: number) => {
  const searchService = new CommerceSearchAdapter({
    searchProducts: async () => ({
      products: [],
      total: 50_000,
      maxPageableResults,
    }),
  } as CommerceProductSearch)
  const service = new ProductSearchService(
    { getServices: () => ({ searchService }) } as unknown as DataSourceFactory,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return new ProductSearchController(service).search(
    'shirt',
    24,
    1,
    {},
    undefined,
    undefined,
    'relevance' as never,
    false
  )
}

describe('product search response', () => {
  it.each([10_000, undefined])(
    'passes on that %s results can be paged',
    async (maxPageableResults) => {
      const response = await searchResponse(maxPageableResults)
      expect(response.total).toBe(50_000)
      expect(response.maxPageableResults).toBe(maxPageableResults)
    }
  )
})
