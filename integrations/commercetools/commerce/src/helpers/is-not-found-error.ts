import { hasStatusCode } from './has-status-code'

/**
 * Checks if an error is a 404 Not Found error from Commercetools
 */
export function isNotFoundError(error: unknown): error is { statusCode: 404 } {
  return hasStatusCode(error) && error.statusCode === 404
}
