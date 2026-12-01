import { checkEndpoint, port, PortOptions } from '@core/integration-kit'
import { AlgoliaSearchService } from './algolia-search.service'
import { createAlgoliaClient } from './create-algolia-client'
import type { AlgoliaOptions } from './env'
import { algoliaErrorMeaning } from './errors'

/** Algolia search port. Options arrive as PortOptions. */
export default port('search', {
  inject: [PortOptions],
  useFactory: (o: AlgoliaOptions) => ({
    searchService: new AlgoliaSearchService(
      createAlgoliaClient(o).client,
      o.indexName
    ),
  }),
  // Algolia's errors as the shopper gets them (a refused query 400; key or index 502; unreachable 503)
  errors: algoliaErrorMeaning,
  // once at boot: the index's settings, read with the search key
  probe: (_search, options) =>
    checkEndpoint(
      `https://${options.appId}-dsn.algolia.net/1/indexes/${encodeURIComponent(String(options.indexName))}/settings`,
      {
        headers: {
          'X-Algolia-Application-Id': String(options.appId),
          'X-Algolia-API-Key': String(options.searchApiKey),
        },
      },
      {
        host: 'ALGOLIA_APP_ID',
        credentials: 'ALGOLIA_SEARCH_API_KEY',
        notFound: 'ALGOLIA_INDEX_NAME',
      }
    ),
})
