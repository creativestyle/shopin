/**
 * Common error translation keys and helper shared across features.
 *
 * Use this when a feature needs to map HTTP status codes to translation keys
 * (e.g. for forms that show different messages per status). Spread COMMON_ERROR_KEYS
 * and add feature-specific keys, then use createErrorTranslationKeyGetter to build
 * a getter. Auth is an example: see features/auth/lib/error-translations.ts.
 */

import { ZodError } from 'zod'
import { HttpError } from './error-utils'

export function createErrorTranslationKeyGetter<T extends string>(
  translationKeyMap: Record<number, T>
): (statusCode: number) => T {
  return (statusCode: number) => {
    return translationKeyMap[statusCode] ?? translationKeyMap[500]
  }
}

/** Status codes and keys shared across features (validation, rate limit, server error). */
export const COMMON_ERROR_KEYS = {
  400: 'errors.validationFailed',
  429: 'errors.tooManyRequests',
  500: 'errors.internalServerError',
} as const

export type CommonErrorTranslationKey =
  (typeof COMMON_ERROR_KEYS)[keyof typeof COMMON_ERROR_KEYS]

/** Keys a page error can show, all in the `common` namespace. */
type PageErrorTranslationKey =
  | 'errors.tooManyRequests'
  | 'errors.internalServerError'
  | 'errors.loadFailed'

/** Whether the failure is the shop's, so a retry can help: 429, 5xx or no status (BFF unreachable). */
export function isRetryableError(error: unknown): boolean {
  const statusCode = HttpError.getStatusCode(error)
  return (
    !(error instanceof ZodError) &&
    (statusCode === null || statusCode === 429 || statusCode >= 500)
  )
}

/**
 * Server components: decides the message and whether a retry can help, in one place.
 * Retryable: 429 → errors.tooManyRequests; no status (BFF unreachable) or 5xx → errors.internalServerError.
 * Not retryable (4xx, a ZodError) → errors.loadFailed whatever the status, which does not ask to try again.
 */
export async function getPageError(
  error: unknown,
  getTCommon: () => Promise<(key: PageErrorTranslationKey) => string>
): Promise<{ message: string; retryable: boolean }> {
  const statusCode = HttpError.getStatusCode(error)
  const retryable = isRetryableError(error)
  const retryKey =
    statusCode === 429 ? 'errors.tooManyRequests' : 'errors.internalServerError'
  const tCommon = await getTCommon()
  return {
    message: tCommon(retryable ? retryKey : 'errors.loadFailed'),
    retryable,
  }
}
