import { renderHook } from '@testing-library/react'
import { useOrderFilters } from '../hooks/use-order-filters'

let searchParams = new URLSearchParams()
const push = jest.fn()

jest.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
  useRouter: () => ({ push }),
  usePathname: () => '/account/orders',
}))

const policy = {
  windowDays: 14,
  cost: { regularPriceInCents: 0, currency: 'EUR' },
}
let returns: typeof policy | null = policy
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { returns } }),
}))

beforeEach(() => {
  searchParams = new URLSearchParams()
  push.mockClear()
  returns = policy
})

describe('useOrderFilters', () => {
  it('reads the page and the filters, leaving out values the BFF would refuse', () => {
    searchParams = new URLSearchParams(
      `page=2&status=Shipped&orderNumber=${'1'.repeat(101)}`
    )

    const { result } = renderHook(() => useOrderFilters())

    expect(result.current).toMatchObject({
      page: 2,
      status: 'Shipped',
      orderNumber: undefined,
      hasFilters: true,
    })
  })

  it.each([
    ['50001', 50001],
    ['50002', 1],
  ])(
    'reads page %p as page %p: the BFF takes no later offset',
    (page, read) => {
      searchParams = new URLSearchParams({ page })
      expect(renderHook(() => useOrderFilters()).result.current.page).toBe(read)
    }
  )

  it.each(['2.01', '1.5', '1e20', '1000000000000000', '0', '-2', 'x', ''])(
    'reads page %p, which the BFF would refuse as an offset, as page 1',
    (page) => {
      searchParams = new URLSearchParams({ page })

      expect(renderHook(() => useOrderFilters()).result.current.page).toBe(1)
    }
  )

  it('leaves out an order number with a control character', () => {
    searchParams = new URLSearchParams('orderNumber=a%09b')

    const { result } = renderHook(() => useOrderFilters())

    expect(result.current).toMatchObject({
      orderNumber: undefined,
      hasFilters: false,
    })
  })

  it('sets a status from page 1 and keeps the order number', () => {
    searchParams = new URLSearchParams('orderNumber=1001&page=3')

    renderHook(() => useOrderFilters()).result.current.setStatus('Shipped')

    expect(push).toHaveBeenCalledWith(
      '/account/orders?orderNumber=1001&status=Shipped'
    )
  })

  it('removes a status set back to all', () => {
    searchParams = new URLSearchParams('status=Open')

    renderHook(() => useOrderFilters()).result.current.setStatus(undefined)

    expect(push).toHaveBeenCalledWith('/account/orders')
  })

  it('removes an order number left empty', () => {
    searchParams = new URLSearchParams('orderNumber=1001&status=Open')

    renderHook(() => useOrderFilters()).result.current.setOrderNumber('  ')

    expect(push).toHaveBeenCalledWith('/account/orders?status=Open')
  })

  it('reads the returns filter while returns are on', () => {
    searchParams = new URLSearchParams('withReturns=true')

    expect(renderHook(() => useOrderFilters()).result.current).toMatchObject({
      withReturns: true,
      returnsOn: true,
      hasFilters: true,
    })
  })

  it.each([
    ['returns are off', 'withReturns=true', null],
    ['the value is not true', 'withReturns=1', policy],
  ])('leaves out the returns filter while %s', (_, query, setting) => {
    searchParams = new URLSearchParams(query)
    returns = setting

    expect(renderHook(() => useOrderFilters()).result.current).toMatchObject({
      withReturns: false,
      hasFilters: false,
    })
  })

  it('sets the returns filter from page 1, and removes it when unset', () => {
    searchParams = new URLSearchParams('status=Open&page=2')

    const { result } = renderHook(() => useOrderFilters())
    result.current.setWithReturns(true)
    result.current.setWithReturns(false)

    expect(push.mock.calls).toEqual([
      ['/account/orders?status=Open&withReturns=true'],
      ['/account/orders?status=Open'],
    ])
  })

  it('clears every filter and the page, and keeps other params', () => {
    searchParams = new URLSearchParams(
      'orderNumber=1001&status=Open&withReturns=true&page=2&from=x'
    )

    renderHook(() => useOrderFilters()).result.current.clearFilters()

    expect(push).toHaveBeenCalledWith('/account/orders?from=x')
  })

  it('pages within the filters', () => {
    searchParams = new URLSearchParams('status=Open')

    renderHook(() => useOrderFilters()).result.current.goToPage(2)

    expect(push).toHaveBeenCalledWith('/account/orders?status=Open&page=2')
  })
})
