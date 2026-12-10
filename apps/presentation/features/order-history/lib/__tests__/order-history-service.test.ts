/**
 * @jest-environment node
 */
import { OrderHistoryService } from '../order-history-service'
import type { BffFetchClient } from '@/lib/bff/types'

const page = { orders: [], total: 0, offset: 0, limit: 20 }

function createService(response = Response.json(page)) {
  const fetchMock = jest
    .fn<Promise<Response>, [string, RequestInit?]>()
    .mockResolvedValue(response)
  const bffFetch: BffFetchClient = { fetch: fetchMock }
  return { service: new OrderHistoryService(bffFetch), fetchMock }
}

const requestedPath = (
  fetchMock: ReturnType<typeof createService>['fetchMock']
) => fetchMock.mock.calls.at(-1)?.[0]

describe('OrderHistoryService.getOrders', () => {
  it('asks for the whole list without parameters', async () => {
    const { service, fetchMock } = createService()

    await expect(service.getOrders()).resolves.toEqual(page)
    expect(requestedPath(fetchMock)).toBe('/order')
  })

  it('sends the page and both filters', async () => {
    const { service, fetchMock } = createService()

    await service.getOrders({
      limit: 5,
      offset: 10,
      orderNumber: '10 01&x',
      status: 'Shipped',
    })

    expect(requestedPath(fetchMock)).toBe(
      '/order?limit=5&offset=10&orderNumber=10+01%26x&status=Shipped'
    )
  })

  it('leaves out filters that are not set', async () => {
    const { service, fetchMock } = createService()

    await service.getOrders({ offset: 0, orderNumber: '', status: undefined })

    expect(requestedPath(fetchMock)).toBe('/order?offset=0')
  })

  it('answers an empty page to a signed-out shopper', async () => {
    const { service } = createService(new Response(null, { status: 401 }))

    await expect(service.getOrders({ status: 'Open' })).resolves.toMatchObject({
      orders: [],
      total: 0,
    })
  })
})
