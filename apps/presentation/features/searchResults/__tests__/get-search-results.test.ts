/**
 * @jest-environment node
 */
import { ITEMS_PER_PAGE, SORT_OPTIONS } from '@config/constants'
import { getSearchResults } from '../get-search-results'

const mockFetch = jest.fn()
jest.mock('@/lib/bff/core/bff-fetch-server', () => ({
  createBffFetchServer: () => Promise.resolve({ fetch: mockFetch }),
}))

const RESPONSE = { products: [], facets: [], total: 0 }

describe('the search page read', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockFetch.mockResolvedValue(Response.json(RESPONSE))
  })

  it('asks the BFF for a page of results with the listing state, outside Next.js data cache', async () => {
    await expect(
      getSearchResults('steel bike', {
        page: 2,
        sort: SORT_OPTIONS.PRICE_ASC,
        filters: { color: ['red'] },
        saleOnly: true,
        priceMin: 1000,
        priceMax: 5000,
      })
    ).resolves.toEqual(RESPONSE)

    const [path, init] = mockFetch.mock.calls[0] as [string, RequestInit]
    const url = new URL(path, 'http://bff')
    expect(url.pathname).toBe('/productSearch')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: 'steel bike',
      limit: String(ITEMS_PER_PAGE),
      page: '2',
      sort: SORT_OPTIONS.PRICE_ASC,
      filters: '{"color":["red"]}',
      saleOnly: 'true',
      priceMin: '1000',
      priceMax: '5000',
    })
    expect(init).toEqual(expect.objectContaining({ cache: 'no-store' }))
    expect(init).not.toHaveProperty('next')
  })

  it('sends no filter the URL does not set', async () => {
    await getSearchResults('steel bike', {
      page: 1,
      sort: SORT_OPTIONS.BEST_MATCH,
      filters: undefined,
      saleOnly: false,
      priceMin: undefined,
      priceMax: undefined,
    })

    const [path] = mockFetch.mock.calls[0] as [string]
    expect([...new URL(path, 'http://bff').searchParams.keys()]).toEqual([
      'query',
      'limit',
      'page',
      'sort',
    ])
  })
})
