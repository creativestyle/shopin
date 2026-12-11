import type { ClassifyError } from '@core/integration-kit'

type AlgoliaClientError = Error & {
  status?: number
  stackTrace?: { response?: { isTimedOut?: boolean } }[]
}

/**
 * Algolia's failures as the shop answers them. The client retries timeouts, unreachable hosts and 5xx on every
 * host and then throws a RetryError. A page beyond the last is answered with no hits, not an error. Any other
 * 4xx is a call our own code or config got wrong: it stays as it is and answers 500.
 */
export const classifyAlgoliaError: ClassifyError = (error) => {
  if (!(error instanceof Error)) {
    return undefined
  }
  const { name, status, stackTrace } = error as AlgoliaClientError
  if (name === 'RetryError') {
    return stackTrace?.every((frame) => frame.response?.isTimedOut)
      ? 'timeout'
      : 'unavailable'
  }
  // The answer wasn't the JSON the API sends
  if (name === 'DeserializationError') {
    return 'bad-gateway'
  }
  return status === 429 ? 'rate-limited' : undefined
}
