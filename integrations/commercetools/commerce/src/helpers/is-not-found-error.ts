import { hasStatusCode } from './has-status-code'

/**
 * Checks if an error is a 404 Not Found error from Commercetools
 */
export function isNotFoundError(error: unknown): error is { statusCode: 404 } {
  return hasStatusCode(error) && error.statusCode === 404
}

/** A 409 because the resource version sent is no longer the current one. */
export function isConcurrentModificationError(error: unknown): boolean {
  if (!hasStatusCode(error) || error.statusCode !== 409) {
    return false
  }
  const errors = (error as { body?: { errors?: { code?: string }[] } }).body
    ?.errors
  return (
    errors?.some((entry) => entry.code === 'ConcurrentModification') ?? false
  )
}
