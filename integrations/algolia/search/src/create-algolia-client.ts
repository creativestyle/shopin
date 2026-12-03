import { algoliasearch } from 'algoliasearch'
export type { SearchResponse } from 'algoliasearch'

export interface AlgoliaClientConfig {
  appId: string
  searchApiKey: string
  indexName: string
}

export type AlgoliaClient = ReturnType<typeof algoliasearch>

export function createAlgoliaClient(config: AlgoliaClientConfig) {
  return {
    // A rate limit answers 503 at once instead of after the client's backoff
    client: algoliasearch(config.appId, config.searchApiKey, {
      maxRateLimitRetries: 0,
    }),
    indexName: config.indexName,
  }
}
