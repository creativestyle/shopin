/**
 * @jest-environment node
 */
import {
  INTERNAL_SECRET_HEADER,
  ITEMS_PER_PAGE,
  SORT_OPTIONS,
} from '@config/constants'
import type { PlpSearchParams } from '@/features/productCollection/parse-search-params'
import { getSearchResults } from '../get-search-results'

const mockFetch = jest.fn()
jest.mock('@/lib/bff/core/bff-fetch-server', () => ({
  createBffFetchServer: () => Promise.resolve({ fetch: mockFetch }),
}))
jest.mock('@/lib/logger/logger-context', () => ({
  getRequestLogger: () => Promise.resolve({}),
  getCorrelationId: () => Promise.resolve('correlation-1'),
  isSyntheticRequest: () => Promise.resolve(false),
}))
jest.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      getAll: () => [
        { name: 'session', value: 'shopper-session' },
        { name: 'consent', value: 'all' },
      ],
    }),
}))

const UNFILTERED: PlpSearchParams = {
  page: 1,
  sort: SORT_OPTIONS.BEST_MATCH,
  filters: undefined,
  saleOnly: false,
  priceMin: undefined,
  priceMax: undefined,
}

const answer = (products: number, total: number, maxPageableResults?: number) =>
  Response.json({
    products: Array.from({ length: products }, (_, index) => ({
      id: `p-${index}`,
      slug: `p-${index}`,
      name: `Product ${index}`,
      image: { src: '/p.png', alt: '' },
    })),
    facets: [],
    total,
    maxPageableResults,
  })

const sentPages = () =>
  mockFetch.mock.calls.map(([path]: [string]) =>
    new URL(path, 'http://bff').searchParams.get('page')
  )

describe('the search page read', () => {
  const secret = process.env.BFF_INTERNAL_SECRET

  beforeEach(() => {
    mockFetch.mockReset()
    mockFetch.mockImplementation(() => Promise.resolve(answer(0, 0)))
    process.env.BFF_INTERNAL_SECRET = 'internal-secret'
  })
  afterAll(() => {
    process.env.BFF_INTERNAL_SECRET = secret
  })

  it('asks the BFF for a page of results with the listing state, outside Next.js data cache', async () => {
    await getSearchResults('steel bike', {
      page: 2,
      sort: SORT_OPTIONS.PRICE_ASC,
      filters: { color: ['red'] },
      saleOnly: true,
      priceMin: 1000,
      priceMax: 5000,
    })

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

  it("reads on the shopper's behalf: their BFF cookies, the correlation id and the internal secret, which keeps it off the storefront server's rate limit", async () => {
    await getSearchResults('steel bike', UNFILTERED)

    const headers = new Headers(
      (mockFetch.mock.calls[0][1] as RequestInit).headers
    )
    expect(headers.get(INTERNAL_SECRET_HEADER)).toBe('internal-secret')
    expect(headers.get('Cookie')).toBe('session=shopper-session')
    expect(headers.get('x-correlation-id')).toBe('correlation-1')
  })

  it('sends no filter the URL does not set', async () => {
    await getSearchResults('steel bike', UNFILTERED)

    const [path] = mockFetch.mock.calls[0] as [string]
    expect([...new URL(path, 'http://bff').searchParams.keys()]).toEqual([
      'query',
      'limit',
      'page',
      'sort',
    ])
  })

  it.each([
    ['every result', undefined, 3],
    ['the first 24 results', 24, 1],
  ])(
    'reads a page past the last one of %s as the last, so the page lists products, not "no results"',
    async (_served, maxPageableResults, lastPage) => {
      mockFetch
        .mockImplementationOnce(() =>
          Promise.resolve(answer(0, 56, maxPageableResults))
        )
        .mockImplementationOnce(() =>
          Promise.resolve(answer(8, 56, maxPageableResults))
        )

      const results = await getSearchResults('shirt', {
        ...UNFILTERED,
        page: 99,
      })

      expect(sentPages()).toEqual(['99', String(lastPage)])
      expect(results.products).toHaveLength(8)
    }
  )

  it('reads once when the page has products, or when the search found none', async () => {
    mockFetch.mockImplementationOnce(() => Promise.resolve(answer(8, 56)))
    await getSearchResults('shirt', { ...UNFILTERED, page: 3 })
    await getSearchResults('zzz', { ...UNFILTERED, page: 2 })

    expect(sentPages()).toEqual(['3', '2'])
  })
})
