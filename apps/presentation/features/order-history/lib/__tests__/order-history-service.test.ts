/**
 * @jest-environment node
 */
import { ZodError } from 'zod'
import { CSRF_TOKEN_HEADER_NAME } from '@config/constants'
import { OrderHistoryService } from '../order-history-service'
import type { BffFetchClient } from '@/lib/bff/types'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Answers the CSRF token request, then the reorder request with the given response. */
function createService(reorderResponse: Response) {
  const fetchMock = jest
    .fn<Promise<Response>, [string, RequestInit?]>()
    .mockImplementation((path) => {
      if (path === '/csrf/token') {
        return Promise.resolve(jsonResponse(200, { token: 'csrf' }))
      }
      return Promise.resolve(reorderResponse)
    })

  const bffFetch: BffFetchClient = { fetch: fetchMock }
  return { service: new OrderHistoryService(bffFetch), fetchMock }
}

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
