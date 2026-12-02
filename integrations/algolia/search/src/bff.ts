import { checkEndpoint, port, PortOptions } from '@core/integration-kit'
import { AlgoliaSearchService } from './algolia-search.service'
import { AttributeMetadataCache } from './attribute-metadata-cache'
import {
  createAlgoliaClient,
  type AlgoliaClient,
} from './create-algolia-client'
import type { AlgoliaOptions } from './env'
import { algoliaErrorMeaning } from './errors'

/** The Algolia client with the search-only key, built once per process (it acts for no shopper). */
const ALGOLIA_CLIENT = Symbol('algolia client')

/** Algolia search port. Options arrive as PortOptions. */
export default port('search', {
  shared: [
    {
      provide: ALGOLIA_CLIENT,
      inject: [PortOptions],
      useFactory: (o: AlgoliaOptions) => createAlgoliaClient(o).client,
    },
    {
      provide: AttributeMetadataCache,
      inject: [ALGOLIA_CLIENT, PortOptions],
      useFactory: (client: AlgoliaClient, o: AlgoliaOptions) =>
        new AttributeMetadataCache(client, o.indexName),
    },
  ],
  inject: [ALGOLIA_CLIENT, PortOptions, AttributeMetadataCache],
  useFactory: (
    client: AlgoliaClient,
    o: AlgoliaOptions,
    metadata: AttributeMetadataCache
  ) => ({
    searchService: new AlgoliaSearchService(client, o.indexName, metadata),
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
