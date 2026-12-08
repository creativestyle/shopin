import type { CredentialsCheck, Port } from '@core/integration-kit'
import { Injectable, Inject, Logger } from '@nestjs/common'
import type { AlgoliaServiceProvider } from './interfaces'
import type { AlgoliaClient } from './create-algolia-client'
import { AlgoliaSearchService } from './algolia-search.service'
import {
  ALGOLIA_CLIENT,
  ALGOLIA_INDEX_NAME,
} from './client/algolia-client.module'

@Injectable()
export class AlgoliaServiceProviderImpl
  implements AlgoliaServiceProvider, Port<'search'>
{
  private readonly searchService: AlgoliaSearchService

  constructor(
    @Inject(ALGOLIA_CLIENT) client: AlgoliaClient,
    @Inject(ALGOLIA_INDEX_NAME) indexName: string
  ) {
    this.searchService = new AlgoliaSearchService(client, indexName)
  }

  getServices() {
    return {
      searchService: this.searchService,
    }
  }
}

/** How long the start waits for Algolia's answer to the check (its client retries over several hosts) */
export const ALGOLIA_CHECK_TIMEOUT_MS = 5000

/**
 * Algolia's check at start, a singleton: false when Algolia rejects the search key (403). A wrong application id names
 * hosts that do not answer, which counts as no answer: a warning at start, and the category stays available.
 */
@Injectable()
export class AlgoliaCredentialsCheck implements CredentialsCheck {
  private readonly logger = new Logger('AlgoliaCredentials')

  constructor(
    @Inject(ALGOLIA_CLIENT) private readonly client: AlgoliaClient,
    @Inject(ALGOLIA_INDEX_NAME) private readonly indexName: string
  ) {}

  async check(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const answer = await Promise.race([
        this.client
          .searchSingleIndex({
            indexName: this.indexName,
            searchParams: { query: '', hitsPerPage: 0 },
          })
          .then(() => 'answered'),
        // the client's own timeouts apply per host and retry, so they do not bound the whole check
        new Promise<'no answer'>((resolve) => {
          timer = setTimeout(resolve, ALGOLIA_CHECK_TIMEOUT_MS, 'no answer')
        }),
      ])
      if (answer === 'no answer') {
        this.logger.warn(
          `Could not check the Algolia credentials at start: no answer within ${ALGOLIA_CHECK_TIMEOUT_MS} ms`
        )
      }
      return true
    } catch (error) {
      if ((error as { status?: unknown }).status === 403) {
        return false
      }
      this.logger.warn(
        `Could not check the Algolia credentials at start: ${error instanceof Error ? error.message : String(error)}`
      )
      return true
    } finally {
      clearTimeout(timer)
    }
  }
}
