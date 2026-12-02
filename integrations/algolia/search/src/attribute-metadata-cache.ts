import type { AlgoliaClient } from './create-algolia-client'
import type { AttributeMetadata } from './mappers/algolia-facets'

const METADATA_CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

/**
 * The index's attribute metadata (display names for facets), the same for every shopper: built once per process
 * (the port's `shared`) and read again after five minutes.
 */
export class AttributeMetadataCache {
  private cache: AttributeMetadata[] | null = null
  private cachedAt = 0

  constructor(
    private readonly client: AlgoliaClient,
    private readonly indexName: string
  ) {}

  async get(): Promise<AttributeMetadata[]> {
    if (this.cache && Date.now() - this.cachedAt < METADATA_CACHE_TTL_MS) {
      return this.cache
    }

    try {
      const settings = await this.client.getSettings({
        indexName: this.indexName,
      })
      const userData = settings.userData as
        | { filterableAttributes?: AttributeMetadata[] }
        | undefined
      this.cache = userData?.filterableAttributes ?? []
    } catch {
      // getSettings requires the `settings` ACL which search-only API keys
      // do not have. Fall back to empty metadata — search still works, but
      // facet labels won't be enriched with display names.
      this.cache = []
    }
    this.cachedAt = Date.now()
    return this.cache
  }
}
