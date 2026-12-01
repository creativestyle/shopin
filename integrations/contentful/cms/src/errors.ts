import type { PortError } from '@core/integration-kit'

/**
 * What a Contentful error means for the shopper (the CMS port's `errors`): a 4xx or GraphQL errors in a 200 are the
 * shop's setup → 502 with a fixed message; 429, 503 → 503; 504 → 504; other 5xx → 502.
 */
export function contentfulErrorMeaning(error: unknown): PortError | undefined {
  const response = (
    error as { response?: { status?: unknown; errors?: unknown } }
  )?.response
  const status = response?.status
  if (typeof status !== 'number') {
    return undefined
  }
  if (status === 429 || status === 503) {
    return { status: 503 }
  }
  if (status === 504) {
    return { status: 504 }
  }
  if (status >= 400 && status < 500) {
    return { status: 502, message: 'The content platform refused the request' }
  }
  if (status >= 500) {
    return { status: 502 }
  }
  // GraphQL errors with a 200 (e.g. a link to an entry that is unpublished or deleted): graphql-request throws them
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return { status: 502, message: 'The content platform refused the request' }
  }
  return undefined
}
