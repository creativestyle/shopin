/**
 * @jest-environment node
 */

import { CORRELATION_ID_HEADER } from '@config/constants'
import { SIGNED_OUT_CODE } from '@core/contracts/auth/signed-out'
import { HttpError } from '@/lib/error-utils'
import type { BffFetchClient } from '../../types'
import { onSignedOut, SignedOutError } from '../../utils/signed-out'
import { BaseService } from '../base-service'

class TestService extends BaseService {
  getCart() {
    return this.get('cart', { queryParams: { token: 'secret' } })
  }

  /** As the customer service reads the shopper: a 401 is nobody signed in */
  getMe() {
    return this.get('customer/me', {
      onError: (res) => (res.status === 401 ? null : undefined),
    })
  }
}

function serviceReturning(res: Response) {
  const client: BffFetchClient = { fetch: jest.fn().mockResolvedValue(res) }
  return new TestService(client)
}

/** The BFF's 401, with `code` in its body. */
const unauthorized = (code?: string) =>
  new Response(
    JSON.stringify({ statusCode: 401, message: 'Unauthorized', code }),
    {
      status: 401,
      statusText: 'Unauthorized',
      headers: { 'content-type': 'application/json' },
    }
  )

describe('BaseService and a sign-in the BFF ended', () => {
  let unsubscribe: () => void
  const listener = jest.fn()
  beforeEach(() => {
    listener.mockClear()
    unsubscribe = onSignedOut(listener)
  })
  afterEach(() => unsubscribe())

  it('throws SignedOutError for the signed-out 401, still an auth error, and tells the page', async () => {
    const err = await serviceReturning(unauthorized(SIGNED_OUT_CODE))
      .getCart()
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(SignedOutError)
    expect(HttpError.isAuthError(err)).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('tells the page even when the caller answers the 401 itself', async () => {
    await expect(
      serviceReturning(unauthorized(SIGNED_OUT_CODE)).getMe()
    ).resolves.toBeNull()

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('treats any other 401 as before: a plain error, nothing told', async () => {
    const err = await serviceReturning(unauthorized())
      .getCart()
      .catch((e: unknown) => e)

    expect(err).not.toBeInstanceOf(SignedOutError)
    expect(HttpError.isAuthError(err)).toBe(true)
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('BaseService error responses', () => {
  it('keeps the status first so HttpError can parse it', async () => {
    const service = serviceReturning(
      new Response(null, {
        status: 409,
        statusText: 'Conflict',
        headers: { [CORRELATION_ID_HEADER]: 'corr-123' },
      })
    )

    const err = await service.getCart().catch((e: unknown) => e)

    expect(HttpError.isConflictError(err)).toBe(true)
    expect((err as Error).message).toBe(
      '409 Conflict (BFF GET cart, correlationId: corr-123)'
    )
  })

  it('omits the correlation id when the header is missing', async () => {
    const service = serviceReturning(
      new Response(null, { status: 500, statusText: 'Internal Server Error' })
    )

    await expect(service.getCart()).rejects.toThrow(
      /^500 Internal Server Error \(BFF GET cart\)$/
    )
  })
})
