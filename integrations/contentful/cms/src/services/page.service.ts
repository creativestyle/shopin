import { Injectable, NotFoundException } from '@nestjs/common'
import { PinoLogger } from 'nestjs-pino'
import { ClientError } from 'graphql-request'
import { z } from 'zod'
import { parseAnswer } from '@core/integration-kit'
import type { ContentPageResponse } from '@core/contracts/content/page'
import type { TeaserResponse } from '@core/contracts/content/teaser'
import { ContentfulGraphQLClientService } from '../client/contentful-graphql-client.service'
import { DEMO_DATA_COMMAND } from '../constants/demo-data'
import {
  AssetItemSchema,
  EntryItemSchema,
  PageCollectionApiResponseSchema,
  TeaserEntryApiResponseSchema,
} from '../schemas'
import {
  collectLinkIdsFromPageResponse,
  injectResolvedLinksIntoPageResponse,
} from '../helpers/page-link-resolution'
import { mapTeaserEntryToResponse } from '../mappers/teaser'
import { mapPageItemToContentPageResponse } from '../mappers/page'
import { PageBySlugQuery } from '../graphql/page-by-slug.query'
import { AssetsByIdQuery } from '../graphql/assets-by-id.query'
import { EntriesByIdQuery } from '../graphql/entries-by-id.query'
import { ContentfulBaseService } from './contentful-base.service'

@Injectable()
export class PageService extends ContentfulBaseService {
  constructor(
    contentful: ContentfulGraphQLClientService,
    private readonly logger: PinoLogger
  ) {
    super(contentful)
    this.logger.setContext(PageService.name)
  }

  /**
   * Fetches a page by slug and locale from Contentful.
   * Each teaser is a separate content model (TeaserBanner, TeaserHeadline, etc.).
   * Rich text assets and entry links are resolved in separate low-complexity queries to stay under the 11000 limit.
   */
  async getPage(
    slug: string,
    locale: string,
    preview = false
  ): Promise<ContentPageResponse> {
    const localeOrDefault = this.resolveLocale(locale)
    let data: unknown
    try {
      data = await this.request(PageBySlugQuery, { slug, locale }, preview)
    } catch (err) {
      if (
        err instanceof ClientError &&
        err.message.includes('Unknown type "Teaser')
      ) {
        throw new Error(
          `Contentful GraphQL schema is missing teaser content types (e.g. TeaserBanner, TeaserHero). ` +
            `Load SHOPin's content model into an empty space with \`${DEMO_DATA_COMMAND}\`, ` +
            `and point CONTENTFUL_SPACE and CONTENTFUL_ENVIRONMENT at it. Original error: ${err.message}`
        )
      }
      throw err
    }

    const { pageCollection } = parseAnswer(
      'contentful page.get',
      PageCollectionApiResponseSchema,
      data
    )
    const page = pageCollection.items[0]

    if (!page) {
      throw new NotFoundException('Page not found')
    }

    // Sets the links on the entries in place: the parsed page holds the same ones
    await this.resolveLinksInPageData(data, localeOrDefault, preview)

    const components: TeaserResponse[] = (
      page.componentsCollection?.items ?? []
    ).flatMap((entry: unknown): TeaserResponse[] => {
      // Validate each teaser independently so one bad entry does not break the whole page.
      const parsedTeaser = TeaserEntryApiResponseSchema.safeParse(entry)

      if (!parsedTeaser.success) {
        // Try to extract __typename for observability; if missing/malformed log as "unknown".
        let teaserType = 'unknown'
        if (typeof entry === 'object' && entry !== null) {
          const maybeType = (entry as { __typename?: unknown }).__typename
          if (typeof maybeType === 'string') {
            teaserType = maybeType
          }
        }

        this.logger.warn(
          { teaserType, issues: parsedTeaser.error.issues },
          'Skipping unsupported or invalid teaser entry from Contentful'
        )
        return []
      }

      const mappedTeaser = mapTeaserEntryToResponse(parsedTeaser.data)
      return mappedTeaser == null ? [] : [mappedTeaser]
    })

    return mapPageItemToContentPageResponse(page, components)
  }

  /**
   * Fetches linked assets and entries by IDs from the raw page response and injects them into
   * the rich text links so mappers can resolve embedded assets, asset and entry hyperlinks.
   * Non-fatal on failure: unresolved assets show placeholders, unresolved entry links render without href.
   */
  private async resolveLinksInPageData(
    data: unknown,
    locale: string,
    preview: boolean
  ): Promise<void> {
    const { assetIds, entryIds } = collectLinkIdsFromPageResponse(data)
    if (assetIds.length === 0 && entryIds.length === 0) {
      return
    }
    const [assets, entries] = await Promise.all([
      this.fetchByIds(
        AssetsByIdQuery,
        'assetCollection',
        AssetItemSchema,
        assetIds,
        locale,
        preview
      ),
      this.fetchByIds(
        EntriesByIdQuery,
        'entryCollection',
        EntryItemSchema,
        entryIds,
        locale,
        preview
      ),
    ])
    if (assets.length > 0 || entries.length > 0) {
      injectResolvedLinksIntoPageResponse(data, assets, entries)
    }
  }

  private async fetchByIds<T>(
    query: string,
    collection: 'assetCollection' | 'entryCollection',
    item: z.ZodType<T>,
    ids: string[],
    locale: string,
    preview: boolean
  ): Promise<T[]> {
    if (ids.length === 0) {
      return []
    }
    try {
      const answer = await this.request(
        query,
        { ids, limit: ids.length, locale },
        preview
      )
      return parseAnswer(
        'contentful page.links',
        z.object({ [collection]: z.object({ items: z.array(item) }) }),
        answer
      )[collection]!.items
    } catch (err) {
      this.logger.warn(
        { err, collection },
        'Failed to resolve rich text links (non-fatal)'
      )
      return []
    }
  }
}
