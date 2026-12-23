import { ITEMS_PER_PAGE } from '@config/constants'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { PlpSearchParams } from '@/features/productCollection/parse-search-params'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { ProductSearchBffService } from './lib/product-search-service'

/** A page of the search page's results, read on the server for every request (never from Next's data cache). */
export async function getSearchResults(
  query: string,
  { page, sort, filters, saleOnly, priceMin, priceMax }: PlpSearchParams
): Promise<ProductSearchResponse> {
  const service = new ProductSearchBffService(await createBffFetchServer())
  return service.searchProducts(
    {
      query,
      limit: ITEMS_PER_PAGE,
      page,
      sort,
      filters,
      saleOnly,
      priceMin,
      priceMax,
    },
    { cache: 'no-store' }
  )
}
