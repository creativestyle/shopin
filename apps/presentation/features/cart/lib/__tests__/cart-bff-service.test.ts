/**
 * @jest-environment node
 */
import { ZodError } from 'zod'
import { CartService } from '../cart-bff-service'
import { PromoCodeError } from '../../promo-code-error'
import { InsufficientStockError } from '@core/contracts/cart/cart'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { SignedOutError } from '@/lib/bff/utils/signed-out'
import { SIGNED_OUT_CODE } from '@core/contracts/auth/signed-out'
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

const cart = {
  id: 'cart-1',
  lineItems: [],
  subtotal: { regularPriceInCents: 0, currency: 'EUR', fractionDigits: 2 },
  grandTotal: { regularPriceInCents: 0, currency: 'EUR', fractionDigits: 2 },
  currency: 'EUR',
  itemCount: 0,
  fields: { giftMessage: 'Happy birthday' },
}

/** The last BFF call: path, method and parsed body. */
function lastCall(fetchMock: ReturnType<typeof createService>['fetchMock']) {
  const [path, init] = fetchMock.mock.calls.at(-1)!
  return [path, init?.method, JSON.parse(String(init?.body))]
}

describe('CartService.applyDiscountCode', () => {
  it('posts the code and returns the discounted cart', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    await expect(
      service.applyDiscountCode({ code: ' SAVE10 ' })
    ).resolves.toMatchObject({ id: 'cart-1' })
    expect(lastCall(fetchMock)).toEqual([
      '/cart/discount-code',
      'POST',
      { code: 'SAVE10' },
    ])
  })

  it('throws PromoCodeError without a reason for a server error', async () => {
    const { service } = createService(
      jsonResponse(500, { statusCode: 500, message: 'Internal server error' })
    )

    const error = await service
      .applyDiscountCode({ code: 'SAVE10' })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(PromoCodeError)
    expect((error as PromoCodeError).reason).toBeNull()
  })

  it('rejects a blank code before calling the BFF', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    await expect(
      service.applyDiscountCode({ code: '   ' })
    ).rejects.toBeInstanceOf(ZodError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('throws PromoCodeError carrying the reason from a 400', async () => {
    const { service } = createService(
      jsonResponse(400, {
        statusCode: 400,
        message: 'Bad request',
        reason: 'outOfPeriod',
      })
    )

    const error = await service
      .applyDiscountCode({ code: 'OLD' })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(PromoCodeError)
    expect((error as PromoCodeError).reason).toBe('outOfPeriod')
  })

  it('throws RateLimitError on 429', async () => {
    const { service } = createService(
      jsonResponse(429, { statusCode: 429, message: 'Too many requests' })
    )

    await expect(service.applyDiscountCode({ code: 'SAVE10' })).rejects.toThrow(
      RateLimitError
    )
  })

  it('throws SignedOutError when the BFF ended the sign-in, not a refused code', async () => {
    const { service } = createService(
      jsonResponse(401, { statusCode: 401, code: SIGNED_OUT_CODE })
    )

    await expect(service.applyDiscountCode({ code: 'SAVE10' })).rejects.toThrow(
      SignedOutError
    )
  })
})

describe('CartService.addItem', () => {
  it('throws InsufficientStockError carrying the available quantity from a 400', async () => {
    const { service } = createService(
      jsonResponse(400, {
        statusCode: 400,
        message: 'Bad request',
        reason: 'insufficientStock',
        details: { availableQuantity: 2 },
      })
    )

    const error = await service
      .addItem({ productId: 'p-1', variantId: '1', quantity: 3 })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(InsufficientStockError)
    expect(error).toMatchObject({ availableQuantity: 2 })
  })

  it('keeps the generic error for any other 400', async () => {
    const { service } = createService(
      jsonResponse(400, { statusCode: 400, message: 'Bad request' })
    )

    const error = await service
      .addItem({ productId: 'p-1', variantId: '1', quantity: 1 })
      .catch((caught: unknown) => caught)

    expect(error).not.toBeInstanceOf(InsufficientStockError)
    expect(String(error)).toMatch(/^Error: 400/)
  })
})

describe('CartService.removeDiscountCode', () => {
  it('deletes the code by its id and returns the cart', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    await expect(
      service.removeDiscountCode({ discountCodeId: 'dc-1' })
    ).resolves.toMatchObject({ id: 'cart-1' })
    expect(lastCall(fetchMock)).toEqual([
      '/cart/discount-code',
      'DELETE',
      { discountCodeId: 'dc-1' },
    ])
  })

  it('rejects an empty id before calling the BFF', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, {}))

    await expect(
      service.removeDiscountCode({ discountCodeId: '  ' })
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('CartService line items', () => {
  it('puts the new quantity of a line', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    await service.updateItem({ lineItemId: 'li-1', quantity: 3 })

    expect(lastCall(fetchMock)).toEqual([
      '/cart/items',
      'PUT',
      { lineItemId: 'li-1', quantity: 3 },
    ])
  })

  it('rejects a quantity below 1 before calling the BFF', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    await expect(
      service.updateItem({ lineItemId: 'li-1', quantity: 0 })
    ).rejects.toBeInstanceOf(ZodError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deletes a line by its id', async () => {
    const { service, fetchMock } = createService(jsonResponse(200, cart))

    await service.removeItem({ lineItemId: 'li-1' })

    expect(lastCall(fetchMock)).toEqual([
      '/cart/items',
      'DELETE',
      { lineItemId: 'li-1' },
    ])
  })
})

describe('CartService.setCartFields', () => {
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
