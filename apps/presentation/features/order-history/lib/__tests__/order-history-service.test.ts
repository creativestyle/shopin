/**
 * @jest-environment node
 */
import { ZodError } from 'zod'
import { CSRF_TOKEN_HEADER_NAME } from '@config/constants'
import { OrderHistoryService } from '../order-history-service'
import { ReturnRefusedError } from '../return-refused-error'
import type { BffFetchClient } from '@/lib/bff/types'

const page = { orders: [], total: 0, offset: 0, limit: 20 }

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Answers the CSRF token request, then the order request with the given response. */
function createService(response: Response = jsonResponse(200, page)) {
  const fetchMock = jest
    .fn<Promise<Response>, [string, RequestInit?]>()
    .mockImplementation((path) => {
      if (path === '/csrf/token') {
        return Promise.resolve(jsonResponse(200, { token: 'csrf' }))
      }
      return Promise.resolve(response)
    })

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

  it.each([
    [true, '/order?withReturns=true'],
    [false, '/order'],
  ])(
    'sends the returns filter only when set (%p)',
    async (withReturns, path) => {
      const { service, fetchMock } = createService()

      await service.getOrders({ withReturns })

      expect(requestedPath(fetchMock)).toBe(path)
    }
  )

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

const cart = {
  id: 'cart-1',
  lineItems: [],
  subtotal: { regularPriceInCents: 0, currency: 'EUR', fractionDigits: 2 },
  grandTotal: { regularPriceInCents: 0, currency: 'EUR', fractionDigits: 2 },
  currency: 'EUR',
  itemCount: 0,
}

describe('OrderHistoryService.reorder', () => {
  it("posts to the order's reorder route with a CSRF token and returns the cart, the lines left out and the count added", async () => {
    const leftOut = [{ name: 'Blue Shirt', reason: 'not-sold' }]
    const { service, fetchMock } = createService(
      jsonResponse(200, { cart, leftOut, addedCount: 2 })
    )

    await expect(service.reorder('order-1')).resolves.toEqual({
      cart,
      leftOut,
      addedCount: 2,
    })
    const [path, init] = fetchMock.mock.calls.at(-1)!
    expect(path).toBe('/order/order-1/reorder')
    expect(init?.method).toBe('POST')
    expect(
      (init?.headers as Record<string, string>)[CSRF_TOKEN_HEADER_NAME]
    ).toBe('csrf')
  })

  it('rejects an answer that does not match the reorder contract', async () => {
    const { service } = createService(
      jsonResponse(200, {
        cart,
        leftOut: [{ name: 'Blue Shirt', reason: 'discontinued' }],
        addedCount: 1,
      })
    )

    await expect(service.reorder('order-1')).rejects.toBeInstanceOf(ZodError)
  })

  it('throws with the status first for an unknown order', async () => {
    const { service } = createService(
      jsonResponse(404, { statusCode: 404, message: 'Not Found' })
    )

    await expect(service.reorder('order-1')).rejects.toThrow(/^404 /)
  })
})

describe('OrderHistoryService.createReturn', () => {
  const request = {
    items: [{ lineItemId: 'line-1', quantity: 1 }],
    reason: 'damaged' as const,
  }

  it('posts the return to the order and answers the order', async () => {
    const order = { id: 'order-1', returnItems: [] }
    const { service, fetchMock } = createService(jsonResponse(200, order))

    await expect(service.createReturn('order 1', request)).resolves.toEqual(
      order
    )
    expect(requestedPath(fetchMock)).toBe('/order/order%201/returns')
  })

  it('rejects a 400 with a return code as a refusal carrying the code', async () => {
    const { service } = createService(
      jsonResponse(400, { code: 'RETURN_WINDOW_CLOSED' })
    )

    const error = await service
      .createReturn('order-1', request)
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ReturnRefusedError)
    expect((error as ReturnRefusedError).code).toBe('RETURN_WINDOW_CLOSED')
  })

  it.each([
    [
      'a 400 with another code',
      jsonResponse(400, { code: 'VALIDATION_ERROR' }),
    ],
    [
      'a 500 with a return code',
      jsonResponse(500, { code: 'RETURN_WINDOW_CLOSED' }),
    ],
  ])('does not take %s for a refusal', async (_, response) => {
    const { service } = createService(response)

    const error = await service
      .createReturn('order-1', request)
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(ReturnRefusedError)
  })
})
