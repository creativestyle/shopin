import { act, renderHook } from '@testing-library/react'
import { useProductSearch } from '../use-product-search'

const searchProducts = jest.fn()
jest.mock('@/lib/bff/core/bff-fetch-client', () => ({
  useBffFetchClient: () => ({}),
}))
jest.mock('../../lib/product-search-service', () => ({
  ProductSearchBffService: jest.fn(() => ({ searchProducts })),
}))

const resultsFor = (query: string) => ({
  products: [{ id: query }],
  facets: [],
  total: 1,
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** Lets the debounce run out and the answered request settle. */
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(300)
  })

const renderSearch = (query: string) =>
  renderHook(({ query }) => useProductSearch(query), {
    initialProps: { query },
  })

beforeEach(() => {
  jest.useFakeTimers()
  searchProducts.mockReset().mockResolvedValue(resultsFor('any'))
})
afterEach(() => jest.useRealTimers())

it('tags the results with their query and keeps them while the next query loads', async () => {
  searchProducts.mockResolvedValueOnce(resultsFor('shirt'))
  const { result, rerender } = renderSearch('shirt')
  await settle()

  expect(result.current).toMatchObject({
    results: resultsFor('shirt'),
    resultsQuery: 'shirt',
    isLoading: false,
  })

  const trousers = deferred<ReturnType<typeof resultsFor>>()
  searchProducts.mockReturnValueOnce(trousers.promise)
  rerender({ query: 'trousers' })
  await settle()

  expect(result.current).toMatchObject({
    results: resultsFor('shirt'),
    resultsQuery: 'shirt',
    isLoading: true,
  })

  await act(async () => trousers.resolve(resultsFor('trousers')))

  expect(result.current).toMatchObject({
    results: resultsFor('trousers'),
    resultsQuery: 'trousers',
    isLoading: false,
  })
})

it('tells whether the results answer the current options or earlier ones', async () => {
  const { result, rerender } = renderHook(
    ({ saleOnly }) => useProductSearch('shirt', { saleOnly }),
    { initialProps: { saleOnly: true as boolean | undefined } }
  )
  await settle()
  expect(result.current.isCurrent).toBe(true)

  const unfiltered = deferred<ReturnType<typeof resultsFor>>()
  searchProducts.mockReturnValueOnce(unfiltered.promise)
  rerender({ saleOnly: undefined })
  expect(result.current).toMatchObject({
    resultsQuery: 'shirt',
    isCurrent: false,
  })
  await settle()
  expect(result.current.isCurrent).toBe(false)

  await act(async () => unfiltered.resolve(resultsFor('shirt')))
  expect(result.current.isCurrent).toBe(true)
})

it('reports a failed request for its query only and searches again on retry', async () => {
  searchProducts.mockRejectedValueOnce(new Error('offline'))
  const { result, rerender } = renderSearch('shirt')
  await settle()

  expect(result.current).toMatchObject({ isError: true, isLoading: false })

  act(() => result.current.retry())
  expect(result.current.isError).toBe(false)

  searchProducts.mockResolvedValueOnce(resultsFor('shirt'))
  await settle()

  expect(searchProducts).toHaveBeenCalledTimes(2)
  expect(result.current).toMatchObject({
    results: resultsFor('shirt'),
    resultsQuery: 'shirt',
    isError: false,
  })

  searchProducts.mockRejectedValueOnce(new Error('offline'))
  rerender({ query: 'trousers' })
  await settle()
  expect(result.current.isError).toBe(true)

  rerender({ query: 'pants' })
  expect(result.current.isError).toBe(false)
})

type SearchArgs = Parameters<typeof useProductSearch>

it.each<[string, SearchArgs]>([
  ['another query', ['trousers']],
  ['the same query with other filters', ['shirt', { page: 2 }]],
])('returns no earlier results when %s fails', async (_, failing) => {
  searchProducts.mockResolvedValueOnce(resultsFor('shirt'))
  const { result, rerender } = renderHook(
    (args: SearchArgs) => useProductSearch(...args),
    { initialProps: ['shirt'] }
  )
  await settle()
  expect(result.current.results).toEqual(resultsFor('shirt'))

  searchProducts.mockRejectedValueOnce(new Error('offline'))
  rerender(failing)
  await settle()

  expect(result.current).toMatchObject({
    results: null,
    resultsQuery: null,
    isLoading: false,
    isError: true,
  })

  rerender(['shirt'])
  expect(result.current.isError).toBe(false)
})

it('ignores the failure of a request that a newer query replaced', async () => {
  const shirt = deferred<never>()
  const trousers = deferred<ReturnType<typeof resultsFor>>()
  searchProducts
    .mockReturnValueOnce(shirt.promise)
    .mockReturnValueOnce(trousers.promise)
  const { result, rerender } = renderSearch('shirt')
  await settle()
  rerender({ query: 'trousers' })
  await settle()

  await act(async () => shirt.reject(new Error('aborted')))
  expect(result.current).toMatchObject({ isLoading: true, isError: false })

  // An error belongs to its query, so a wrongly kept one shows only there
  rerender({ query: 'shirt' })
  expect(result.current.isError).toBe(false)

  rerender({ query: 'trousers' })
  await act(async () => trousers.resolve(resultsFor('trousers')))
  expect(result.current).toMatchObject({
    results: resultsFor('trousers'),
    resultsQuery: 'trousers',
    isLoading: false,
    isError: false,
  })
})

it('ignores the late results of a request that a newer query replaced', async () => {
  const shirt = deferred<ReturnType<typeof resultsFor>>()
  searchProducts
    .mockReturnValueOnce(shirt.promise)
    .mockResolvedValueOnce(resultsFor('trousers'))
  const { result, rerender } = renderSearch('shirt')
  await settle()
  rerender({ query: 'trousers' })
  await settle()

  await act(async () => shirt.resolve(resultsFor('shirt')))
  expect(result.current).toMatchObject({
    results: resultsFor('trousers'),
    resultsQuery: 'trousers',
    isLoading: false,
    isError: false,
  })
})

it('does not search a query below the minimum length', async () => {
  const { result } = renderSearch('ab')
  await settle()

  expect(searchProducts).not.toHaveBeenCalled()
  expect(result.current).toMatchObject({
    results: null,
    resultsQuery: null,
    isLoading: false,
    isError: false,
  })
})
