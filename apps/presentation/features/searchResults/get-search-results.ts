import { cookies } from 'next/headers'
import { ITEMS_PER_PAGE } from '@config/constants'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { PlpSearchParams } from '@/features/productCollection/parse-search-params'
import { createBffFetchWithCookies } from '@/lib/bff/core/bff-fetch-server-with-cookies'
import { ProductSearchBffService } from './lib/product-search-service'

/**
 * A page of the search page's results, read on the server for every request (never from Next's data cache), on the
 * shopper's behalf: with the internal secret the BFF does not count it against the storefront server's rate limit.
 * A page past the last one is read as the last.
 */
export async function getSearchResults(
  query: string,
  { page, sort, filters, saleOnly, priceMin, priceMax }: PlpSearchParams
): Promise<ProductSearchResponse> {
  const service = new ProductSearchBffService(
    await createBffFetchWithCookies((await cookies()).getAll())
  )
  const read = (pageToRead: number) =>
    service.searchProducts(
      {
        query,
        limit: ITEMS_PER_PAGE,
        page: pageToRead,
        sort,
        filters,
        saleOnly,
        priceMin,
        priceMax,
      },
      { cache: 'no-store' }
    )

  const results = await read(page)
  const { products, total, maxPageableResults = total } = results
  const lastPage = Math.ceil(
    Math.min(total, maxPageableResults) / ITEMS_PER_PAGE
  )
  return products.length === 0 && page > lastPage && lastPage > 0
    ? read(lastPage)
    : results
}
