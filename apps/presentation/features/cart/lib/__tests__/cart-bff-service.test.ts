/**
 * @jest-environment node
 */
import { ZodError } from 'zod'
import { CartService } from '../cart-bff-service'
import { PromoCodeError } from '../promo-code-error'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import type { BffFetchClient } from '@/lib/bff/types'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Answers the CSRF token request, then the cart request with the given response. */
function createService(cartResponse: Response) {
  const fetchMock = jest
    .fn<Promise<Response>, [string, RequestInit?]>()
    .mockImplementation((path) => {
      if (path === '/csrf/token') {
        return Promise.resolve(jsonResponse(200, { token: 'csrf' }))
      }
      return Promise.resolve(cartResponse)
    })

  const bffFetch: BffFetchClient = { fetch: fetchMock }
  return { service: new CartService(bffFetch), fetchMock }
}

describe('CartService.applyDiscountCode', () => {
  it('throws PromoCodeError carrying the reason from a 400', async () => {
    const { service } = createService(
      jsonResponse(400, {
        statusCode: 400,
        message: 'Bad request',
        reason: 'expired',
      })
    )

    const error = await service
      .applyDiscountCode({ code: 'OLD' })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(PromoCodeError)
    expect((error as PromoCodeError).reason).toBe('expired')
  })

  it('throws RateLimitError on 429', async () => {
    const { service } = createService(
      jsonResponse(429, { statusCode: 429, message: 'Too many requests' })
    )

    await expect(service.applyDiscountCode({ code: 'SAVE10' })).rejects.toThrow(
      RateLimitError
    )
  })
})

describe('CartService.removeDiscountCode', () => {
  it('rejects an empty id before calling the BFF', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, {}))

    await expect(
      service.removeDiscountCode({ discountCodeId: '  ' })
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('CartService.setCartFields', () => {
  const cart = {
    id: 'cart-1',
    lineItems: [],
    subtotal: { regularPriceInCents: 0, currency: 'EUR', fractionDigits: 2 },
    grandTotal: { regularPriceInCents: 0, currency: 'EUR', fractionDigits: 2 },
    currency: 'EUR',
    itemCount: 0,
    fields: { giftMessage: 'Happy birthday' },
  }

  it('puts the fields to the BFF and returns the cart with them', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    const saved = await service.setCartFields({
      fields: { giftMessage: 'Happy birthday' },
    })

    const [path, init] = fetchMock.mock.calls.at(-1)!
    expect([path, init?.method, JSON.parse(String(init?.body))]).toEqual([
      '/cart/fields',
      'PUT',
      { fields: { giftMessage: 'Happy birthday' } },
    ])
    expect(saved.fields).toEqual({ giftMessage: 'Happy birthday' })
  })

  it('rejects a field name the contract does not allow before calling the BFF', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    await expect(
      service.setCartFields({ fields: { 'gift-message': 'x' } })
    ).rejects.toBeInstanceOf(ZodError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
