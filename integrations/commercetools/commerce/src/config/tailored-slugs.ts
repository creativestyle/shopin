import { Injectable, Logger } from '@nestjs/common'
import { ServerClientService } from '@integrations/commercetools-core'
import { z } from 'zod'
import { LocalizedStringApiResponseSchema } from '../schemas/localized-string'

/** How long a store's slug index is kept */
const SLUG_INDEX_TTL_MS = 5 * 60_000
/** A slug the index misses rebuilds an index older than this, so a just-published slug opens */
const MISS_REBUILD_AFTER_MS = 60_000
/** No rebuild is tried this long after a failed one */
const RETRY_AFTER_FAILURE_MS = 30_000
const PAGE_SIZE = 500

/** Only what the index reads, so another field of one tailoring cannot break the store's index */
const SlugPageSchema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      product: z.object({ id: z.string() }),
      published: z.boolean(),
      current: z.object({ slug: LocalizedStringApiResponseSchema.optional() }),
    })
  ),
})

/** language → tailored slug → product id */
type SlugIndex = Map<string, Map<string, string>>

interface StoreSlugs {
  /** The last index built */
  index?: SlugIndex
  /** When the build of `index` started */
  builtAt?: number
  failedAt?: number
  rebuild?: Promise<void>
}

/** The slugs of each store's published product tailoring, per store key. */
@Injectable()
export class TailoredSlugs {
  private readonly logger = new Logger(TailoredSlugs.name)
  private readonly stores = new Map<string, StoreSlugs>()

  constructor(private readonly serverClientService: ServerClientService) {}

  /** The product by the index already built, without waiting; a missing or expired index is read in the background. */
  builtProductId(
    storeKey: string,
    language: string,
    slug: string
  ): string | undefined {
    if (this.age(storeKey) >= SLUG_INDEX_TTL_MS) {
      void this.rebuild(storeKey)
    }
    return this.stores.get(storeKey)?.index?.get(language)?.get(slug)
  }

  /** The product whose published tailoring in the store has this slug; a failed read serves the last index built. */
  async productId(
    storeKey: string,
    language: string,
    slug: string
  ): Promise<string | undefined> {
    if (this.age(storeKey) === Infinity) {
      await this.rebuild(storeKey)
    }
    const found = this.builtProductId(storeKey, language, slug)
    if (found === undefined && this.age(storeKey) >= MISS_REBUILD_AFTER_MS) {
      await this.rebuild(storeKey)
      return this.builtProductId(storeKey, language, slug)
    }
    return found
  }

  private age(storeKey: string): number {
    const builtAt = this.stores.get(storeKey)?.builtAt
    return builtAt === undefined ? Infinity : Date.now() - builtAt
  }

  /** One rebuild at a time per store; none for RETRY_AFTER_FAILURE_MS after a failed one. */
  private rebuild(storeKey: string): Promise<void> {
    const store = this.stores.get(storeKey) ?? {}
    this.stores.set(storeKey, store)
    if (store.rebuild) {
      return store.rebuild
    }
    if (
      store.failedAt !== undefined &&
      Date.now() - store.failedAt < RETRY_AFTER_FAILURE_MS
    ) {
      return Promise.resolve()
    }
    const startedAt = Date.now()
    store.rebuild = this.build(storeKey)
      .then(
        (index) => {
          store.index = index
          store.builtAt = startedAt
          store.failedAt = undefined
        },
        (err: unknown) => {
          store.failedAt = Date.now()
          this.logger.warn(
            { err, ctStoreKey: storeKey },
            `Failed to read the tailored product slugs of commercetools Store "${storeKey}".`
          )
        }
      )
      .finally(() => {
        store.rebuild = undefined
      })
    return store.rebuild
  }

  private async build(storeKey: string): Promise<SlugIndex> {
    const index: SlugIndex = new Map()
    let lastId: string | undefined
    for (;;) {
      const { body } = await this.serverClientService
        .getClient()
        .inStoreKeyWithStoreKeyValue({ storeKey })
        .productTailoring()
        .get({
          queryArgs: {
            where: lastId
              ? `published = true and id > "${lastId}"`
              : 'published = true',
            sort: 'id asc',
            limit: PAGE_SIZE,
            withTotal: false,
          },
        })
        .execute()
      const { results } = SlugPageSchema.parse(body)
      for (const tailoring of results) {
        if (tailoring.published !== true) {
          continue
        }
        for (const [language, slug] of Object.entries(
          tailoring.current.slug ?? {}
        )) {
          if (slug) {
            const slugs = index.get(language) ?? new Map<string, string>()
            slugs.set(slug, tailoring.product.id)
            index.set(language, slugs)
          }
        }
      }
      if (results.length < PAGE_SIZE) {
        return index
      }
      lastId = results[results.length - 1]!.id
    }
  }
}
