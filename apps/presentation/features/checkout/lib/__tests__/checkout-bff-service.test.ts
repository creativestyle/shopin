/**
 * @jest-environment node
 */
import { CheckoutService } from '../checkout-bff-service'
import { PromoCodeError } from '@/features/cart/promo-code-error'
import type { BffFetchClient } from '@/lib/bff/types'

function serviceAnswering(status: number, body: unknown) {
  const bffFetch: BffFetchClient = {
    fetch: jest.fn(async (path: string) =>
      path === '/csrf/token'
        ? Response.json({ token: 'csrf' })
        : Response.json(body, { status })
    ),
  }
  return new CheckoutService(bffFetch)
}

describe('CheckoutService.initiatePayment', () => {
  it('throws PromoCodeError with the reason of a code that stopped applying', async () => {
    const error = await serviceAnswering(400, { reason: 'notApplicable' })
      .initiatePayment()
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(PromoCodeError)
    expect((error as PromoCodeError).reason).toBe('notApplicable')
  })

  it('leaves a 400 without a code reason to the default handling', async () => {
    const error = await serviceAnswering(400, { message: 'Bad request' })
      .initiatePayment()
      .catch((caught: unknown) => caught)

    expect(error).not.toBeInstanceOf(PromoCodeError)
    expect(String(error)).toContain('400')
  })
})
