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
 * How long one host may take: until its response starts, then until its body is complete. 2 s is the library's
 * default wait for a response on Node, and for a body in its browser build. A host that ran out of time is followed
 * by the next of the four, so a search nobody answers ends after 8 s, or 16 s when it first reads the index settings.
 * Every call here is a read.
 */
export const ALGOLIA_HOST_TIMEOUT_MS = 2_000

/**
 * Gives each host the same timeout, where the client would wait 4 to 6 times longer after each host that timed out,
 * and sends a request once more after a 429 whose Retry-After is at most 2 s, after exactly that wait. Network errors,
 * 5xx and timeouts stay with the client's own rule: the next host, with no backoff.
 */
export function rateLimitRequester(requester: Requester): Requester {
  return {
    async send(sent) {
      const request = {
        ...sent,
        connectTimeout: ALGOLIA_HOST_TIMEOUT_MS,
        responseTimeout: ALGOLIA_HOST_TIMEOUT_MS,
      }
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
