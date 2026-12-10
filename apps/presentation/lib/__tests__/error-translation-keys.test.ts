import { ProductSlugSchema } from '@core/contracts/product/product-page'
import { isRetryableError } from '../error-translation-keys'
import { RateLimitError } from '../bff/utils/rate-limit-error'

function zodErrorOf(run: () => unknown): unknown {
  try {
    run()
  } catch (err) {
    return err
  }
  throw new Error('expected a ZodError')
}

describe('isRetryableError', () => {
  it.each([
    ['no status (BFF unreachable, dropped socket)', new Error('fetch failed')],
    ['429', new RateLimitError()],
    ['500', new Error('500 Internal Server Error (BFF GET /x)')],
    ['503', new Error('503 Service Unavailable (BFF GET /x)')],
  ])('offers a retry for %s', (_, error) => {
    expect(isRetryableError(error)).toBe(true)
  })

  it.each([
    ['400', new Error('400 Bad Request (BFF GET /x)')],
    ['404', new Error('404 Not Found (BFF GET /x)')],
    [
      'a ZodError (slug over 255 characters)',
      zodErrorOf(() => ProductSlugSchema.parse('a'.repeat(256))),
    ],
  ])('offers no retry for %s', (_, error) => {
    expect(isRetryableError(error)).toBe(false)
  })
})
