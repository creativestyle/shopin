import { SORT_OPTIONS } from '@config/constants'
import type {
  ProductSearchParams,
  ProductSearchService,
} from '@core/contracts/core/data-source-interfaces'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import { CommerceSearchAdapter } from './commerce-search.adapter'

const commerceAnswer: ProductSearchResponse = {
  products: [
    {
      id: 'bike-1',
      slug: 'steel-bike',
      name: 'Steel Bike',
      image: { src: '/bike.png', alt: 'Steel Bike' },
      price: { regularPriceInCents: 49900, currency: 'EUR' },
      variantId: '1',
      variantCount: 3,
    },
  ],
  facets: [
    {
      name: 'color',
      label: 'Color',
      displayType: 'color',
      terms: [{ term: 'red', label: 'Red', count: 4 }],
    },
  ],
  priceRange: {
    minPriceInCents: 19900,
    maxPriceInCents: 99900,
    currency: 'EUR',
    fractionDigits: 2,
  },
  total: 37,
  maxPageableResults: 10_000,
}

/** A commerce product search that answers `commerceAnswer` and keeps what it was asked. */
function commerceSearch() {
  const asked: ProductSearchParams[] = []
  const service: ProductSearchService = {
    searchProducts: async (params) => {
      asked.push(params)
      return commerceAnswer
    },
  }
  return { asked, adapter: new CommerceSearchAdapter(service) }
}

describe('search without a search integration', () => {
  it("passes the query, filters, price range, sort and paging to the commerce integration's faceted product search", async () => {
    const { asked, adapter } = commerceSearch()

    await adapter.searchProducts({
      query: 'steel bike',
      language: 'de-DE',
      limit: 24,
      page: 3,
      filters: { color: ['red', 'blue'], size: ['M'] },
      priceMin: 10000,
      priceMax: 50000,
      sort: SORT_OPTIONS.PRICE_DESC,
      saleOnly: true,
    })

    expect(asked).toEqual([
      {
        query: 'steel bike',
        faceted: true,
        limit: 24,
        page: 3,
        filters: { color: ['red', 'blue'], size: ['M'] },
        priceMin: 10000,
        priceMax: 50000,
        sort: SORT_OPTIONS.PRICE_DESC,
        saleOnly: true,
      },
    ])
  })

  it("returns the commerce integration's products, facets, price range and total, and how many it pages", async () => {
    const { adapter } = commerceSearch()

    await expect(
      adapter.searchProducts({ query: 'steel bike', language: 'en-US' })
    ).resolves.toEqual({
      products: commerceAnswer.products,
      facets: commerceAnswer.facets,
      priceRange: commerceAnswer.priceRange,
      total: 37,
      maxPageableResults: 10_000,
    })
  })
})
