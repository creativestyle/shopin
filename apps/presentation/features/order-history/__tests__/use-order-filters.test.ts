import { renderHook } from '@testing-library/react'
import { useOrderFilters } from '../hooks/use-order-filters'

let searchParams = new URLSearchParams()
const push = jest.fn()

jest.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
  useRouter: () => ({ push }),
  usePathname: () => '/account/orders',
}))

beforeEach(() => {
  searchParams = new URLSearchParams()
  push.mockClear()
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

  it('clears both filters and the page, and keeps other params', () => {
    searchParams = new URLSearchParams(
      'orderNumber=1001&status=Open&page=2&from=x'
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
