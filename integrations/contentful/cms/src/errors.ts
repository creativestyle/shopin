import { ClientError } from 'graphql-request'
import type { ClassifyError } from '@core/integration-kit'

/**
 * Contentful's failures as the shop answers them. Anything else stays as it is and answers 500: a GraphQL error
 * (status 200 with `errors`) or another 4xx is a query, token or space our own code or config got wrong.
 */
export const classifyContentfulError: ClassifyError = (error) => {
  if (error instanceof ClientError) {
    const { status } = error.response
    if (status === 429) {
      return 'rate-limited'
    }
    if (status === 503) {
      return 'unavailable'
    }
    if (status === 504) {
      return 'timeout'
    }
    // A success status without GraphQL errors failed only because the answer wasn't GraphQL
    if (status < 300 && !error.response.errors) {
      return 'bad-gateway'
    }
    return status >= 500 ? 'bad-gateway' : undefined
  }
  // A JSON answer that doesn't parse: graphql-request parses it without wrapping the failure
  if (error instanceof SyntaxError) {
    return 'bad-gateway'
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
