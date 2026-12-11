import { ProductSlugSchema } from '@core/contracts/product/product-page'
import { getPageError } from '../error-translation-keys'
import { RateLimitError } from '../bff/utils/rate-limit-error'

function zodErrorOf(run: () => unknown): unknown {
  try {
    run()
  } catch (err) {
    return err
  }
  throw new Error('expected a ZodError')
}

const tCommon = async () => (key: string) => key

describe('getPageError', () => {
  it.each([
    [
      'no status (BFF unreachable, dropped socket)',
      new Error('fetch failed'),
      'errors.internalServerError',
    ],
    ['429', new RateLimitError(), 'errors.tooManyRequests'],
    [
      '500',
      new Error('500 Internal Server Error (BFF GET /x)'),
      'errors.internalServerError',
    ],
    [
      '503',
      new Error('503 Service Unavailable (BFF GET /x)'),
      'errors.internalServerError',
    ],
  ])('offers a retry for %s, with %s', async (_, error, message) => {
    expect(await getPageError(error, tCommon)).toEqual({
      message,
      retryable: true,
    })
  })

  it.each([
    [
      '400',
      new Error('400 Bad Request (BFF GET /x)'),
      'errors.validationFailed',
    ],
    ['403', new Error('403 Forbidden (BFF GET /x)'), 'errors.loadFailed'],
    ['404', new Error('404 Not Found (BFF GET /x)'), 'errors.loadFailed'],
    [
      'a ZodError (slug over 255 characters)',
      zodErrorOf(() => ProductSlugSchema.parse('a'.repeat(256))),
      'errors.loadFailed',
    ],
  ])(
    'offers no retry for %s, and no "try again" in its message',
    async (_, error, message) => {
      expect(await getPageError(error, tCommon)).toEqual({
        message,
        retryable: false,
      })
    }
  )
})
