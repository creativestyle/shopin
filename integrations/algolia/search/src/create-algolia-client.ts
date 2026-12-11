import { algoliasearch } from 'algoliasearch'
import { createHttpRequester } from '@algolia/requester-node-http'
import { retryAfterMs } from '@core/integration-kit'
export type { SearchResponse } from 'algoliasearch'

export interface AlgoliaClientConfig {
  appId: string
  searchApiKey: string
  indexName: string
}

export type AlgoliaClient = ReturnType<typeof algoliasearch>

type Requester = ReturnType<typeof createHttpRequester>

/**
 * Sends a request once more after a 429 whose Retry-After is at most 2 s, after exactly that wait. Network errors,
 * 5xx and timeouts stay with the client's own rule: the next host, with no backoff.
 */
export function rateLimitRequester(requester: Requester): Requester {
  return {
    async send(request) {
      const response = await requester.send(request)
      const wait =
        response.status === 429
          ? retryAfterMs(response.headers?.['retry-after'])
          : undefined
      if (wait === undefined) {
        return response
      }
      await new Promise((resolve) => setTimeout(resolve, wait))
      return requester.send(request)
    },
  }
}

/** `requester`: the HTTP requester under the rate-limit rule; Node's own by default. */
export function createAlgoliaClient(
  config: AlgoliaClientConfig,
  requester: Requester = createHttpRequester()
) {
  return {
    // A rate limit the requester did not resend answers 503 at once instead of after the client's backoff
    client: algoliasearch(config.appId, config.searchApiKey, {
      maxRateLimitRetries: 0,
      requester: rateLimitRequester(requester),
    }),
    indexName: config.indexName,
  }
}
