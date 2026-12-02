import { ClientError } from 'graphql-request'
import type { ClassifyError } from '@core/integration-kit'

/**
 * Contentful's failures as the shop answers them. Anything else stays as it is and answers 500: a GraphQL error
 * (status 200) or another 4xx is a query, token or space our own code or config got wrong.
 */
export const classifyContentfulError: ClassifyError = (error) => {
  if (error instanceof ClientError) {
    const { status } = error.response
    if (status === 429 || status === 503) {
      return 'unavailable'
    }
    if (status === 504) {
      return 'timeout'
    }
    return status >= 500 ? 'bad-gateway' : undefined
  }
  // An aborted fetch rejects with a DOMException, which isn't an Error in every realm
  const name = (error as { name?: unknown } | null)?.name
  if (name === 'AbortError' || name === 'TimeoutError') {
    return 'timeout'
  }
  // What fetch throws when no answer came back
  return error instanceof TypeError && error.message === 'fetch failed'
    ? 'unavailable'
    : undefined
}
