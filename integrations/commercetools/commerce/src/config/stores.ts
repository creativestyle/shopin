import { Inject, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { optionsToken, type IntegrationOptions } from '@core/integration-kit'
import { I18N_CONFIG, type SupportedLocale } from '@config/constants'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import { resolveCountryFromLanguage } from '@core/i18n/language-tag-utils'
import { ServerClientService } from '@integrations/commercetools-core'
import { z } from 'zod'
import { PORT } from '../descriptor'
import {
  CommercetoolsStoreApiResponseSchema,
  type CommercetoolsStoreApiResponse,
} from '../schemas/store-config'

const StoreKeysSchema = z.record(z.string(), z.string().min(1))

function checkLanguages(keys: Record<string, string>, source: string): void {
  for (const language of Object.keys(keys)) {
    if (!I18N_CONFIG.supportedLocales.includes(language as SupportedLocale)) {
      throw new Error(
        `Unknown language "${language}" in ${source}. Languages: ${I18N_CONFIG.supportedLocales.join(', ')}.`
      )
    }
  }
}

/** `en-US:us-store,de-DE:eu-store` → `{ 'en-US': 'us-store', 'de-DE': 'eu-store' }` */
function parseEnv(raw: string): Record<string, string> {
  const pairs = raw.split(',').map((pair) => pair.trim())
  const languages = new Set<string>()
  return Object.fromEntries(
    pairs.filter(Boolean).map((pair) => {
      const parts = pair.split(':').map((part) => part.trim())
      if (parts.length !== 2 || !parts.every(Boolean)) {
        throw new Error(
          `COMMERCETOOLS_STORE_KEYS: "${pair}" is not language:storeKey, e.g. en-US:us-store.`
        )
      }
      if (languages.has(parts[0])) {
        throw new Error(
          `COMMERCETOOLS_STORE_KEYS: "${parts[0]}" is given twice.`
        )
      }
      languages.add(parts[0])
      return parts
    })
  )
}

/** The commercetools Store per language: the shop config's `storeKeys`, else COMMERCETOOLS_STORE_KEYS. A language with neither stops the BFF at start. */
export function resolveStoreKeys(
  option: unknown,
  env: string | undefined
): Record<SupportedLocale, string> {
  const parsed = StoreKeysSchema.optional().safeParse(option)
  if (!parsed.success) {
    throw new Error(
      "storeKeys in the shop config's commerce options must be { language: storeKey }, e.g. { 'en-US': 'us-store' }."
    )
  }
  const keys = parsed.data ?? {}
  const fromEnv = parseEnv(env ?? '')
  checkLanguages(keys, 'storeKeys')
  checkLanguages(fromEnv, 'COMMERCETOOLS_STORE_KEYS')
  return Object.fromEntries(
    I18N_CONFIG.supportedLocales.map((language) => {
      const key = keys[language] ?? fromEnv[language]
      if (!key) {
        throw new Error(
          `No commercetools Store for language "${language}": set storeKeys in the shop config's commerce options, e.g. { 'en-US': 'us-store' }, or COMMERCETOOLS_STORE_KEYS, e.g. en-US:us-store,de-DE:eu-store.`
        )
      }
      return [language, key]
    })
  ) as Record<SupportedLocale, string>
}

/** A 404 for the store itself; a wrong project key also answers 404, with code General. */
const isMissingStore = (err: unknown) => {
  const { statusCode, body } = err as {
    statusCode?: unknown
    body?: { errors?: { code?: unknown }[] }
  }
  return (
    statusCode === 404 &&
    !!body?.errors?.some((e) => e.code === 'ResourceNotFound')
  )
}

/** commercetools price selection: the query parameters that pick a variant's `price`. */
export interface PriceSelection {
  priceCurrency: string
  priceCountry: string
  /** The store's distribution channel, when it has one */
  priceChannel?: string
}

/** A product selection of a store, as its assortment needs it */
export interface StoreProductSelection {
  id: string
  active: boolean
  /** `Individual` includes its products, `IndividualExclusion` excludes them; unknown when not expanded */
  mode?: string
}

/** Which products a store offers: `all` the catalog, `none` nothing, `selected` what commercetools' selection rules leave. */
export type StoreAssortment =
  | { kind: 'all' }
  | {
      kind: 'none' | 'selected'
      storeId: string
      storeKey: string
      selections: StoreProductSelection[]
    }

const SELECTION_EXPAND = 'productSelections[*].productSelection'

/** The assortment of the store with key `storeKey`, as read */
export function storeAssortment(
  storeKey: string,
  store: CommercetoolsStoreApiResponse
): StoreAssortment {
  const selections = (store.productSelections ?? []).map(
    ({ productSelection, active }) => ({
      id: productSelection.id,
      active,
      ...(productSelection.obj?.mode && { mode: productSelection.obj.mode }),
    })
  )
  if (selections.length === 0) {
    return { kind: 'all' }
  }
  if (!store.id) {
    throw new Error(`commercetools Store "${storeKey}" was read without its id`)
  }
  const assortment = { storeId: store.id, storeKey, selections }
  if (selections.some((s) => s.active)) {
    return { kind: 'selected', ...assortment }
  }
  // Only inactive selections: an inclusion one empties the store, exclusion ones alone leave it whole
  if (selections.some((s) => s.mode === 'Individual')) {
    return { kind: 'none', ...assortment }
  }
  if (selections.every((s) => s.mode === 'IndividualExclusion')) {
    return { kind: 'all' }
  }
  // A mode not read: commercetools decides
  return { kind: 'selected', ...assortment }
}

/** How long a store read is kept: a Merchant Center change (channels, countries, product selections) shows within this time. */
const STORE_TTL_MS = 5 * 60_000

/** Each language's commercetools Store, kept for STORE_TTL_MS; the store's channels are configured there only. */
@Injectable()
export class CommercetoolsStores {
  private readonly logger = new Logger(CommercetoolsStores.name)
  private readonly keys: Record<SupportedLocale, string>
  private readonly cache = new Map<
    string,
    { store: Promise<CommercetoolsStoreApiResponse>; expires: number }
  >()
  /** The last store each key read: served while a later read fails */
  private readonly lastRead = new Map<string, CommercetoolsStoreApiResponse>()

  constructor(
    @Inject(optionsToken(PORT)) options: IntegrationOptions,
    config: ConfigService,
    private readonly serverClientService: ServerClientService
  ) {
    this.keys = resolveStoreKeys(
      options.storeKeys,
      config.get<string>('COMMERCETOOLS_STORE_KEYS')
    )
  }

  storeKey(language: string): string {
    return (
      this.keys[language as SupportedLocale] ??
      this.keys[I18N_CONFIG.defaultLocale]
    )
  }

  /**
   * The language's store; one that cannot be read is logged, read again on the next call, and comes back as the
   * store read before (unless it no longer exists), else `undefined`, or throws when `required` (a write that would
   * keep the missing channel).
   */
  getStore(
    language: string,
    required: true
  ): Promise<CommercetoolsStoreApiResponse>
  getStore(
    language: string,
    required?: boolean
  ): Promise<CommercetoolsStoreApiResponse | undefined>
  async getStore(
    language: string,
    required = false
  ): Promise<CommercetoolsStoreApiResponse | undefined> {
    const key = this.storeKey(language)
    const cached = this.cache.get(key)
    const entry =
      cached && cached.expires > Date.now()
        ? cached
        : {
            store: this.serverClientService
              .getClient()
              .stores()
              .withKey({ key })
              .get({ queryArgs: { expand: [SELECTION_EXPAND] } })
              .execute()
              .then(({ body }) => {
                const store = this.parse(key, body)
                this.lastRead.set(key, store)
                return store
              }),
            expires: Date.now() + STORE_TTL_MS,
          }
    this.cache.set(key, entry)
    try {
      return await entry.store
    } catch (err) {
      if (this.cache.get(key) === entry) {
        this.cache.delete(key)
      }
      this.logger.warn(
        { err, ctStoreKey: key },
        `Failed to read commercetools Store "${key}".`
      )
      // A store that no longer exists is forgotten, so no later failure serves it: the 404 handling below applies
      if (isMissingStore(err)) {
        this.lastRead.delete(key)
      }
      const last = this.lastRead.get(key)
      if (last) {
        return last
      }
      // A store key that names no store is the shop config's fault, not a missing product or cart: a 500 that says so
      if (required && isMissingStore(err)) {
        throw new Error(
          `commercetools Store "${key}" for "${language}" could not be read`,
          { cause: err }
        )
      }
      if (required) {
        throw err
      }
      return undefined
    }
  }

  /** The language's currency and country, and its store's distribution channel (the first when it has several). */
  async priceSelection(
    language: string,
    { required = false } = {}
  ): Promise<PriceSelection> {
    const priceChannel = (await this.getStore(language, required))
      ?.distributionChannels?.[0]?.id
    return {
      priceCurrency: resolveCurrencyFromLanguage(language),
      priceCountry: resolveCountryFromLanguage(language),
      ...(priceChannel && { priceChannel }),
    }
  }

  /** The language's store assortment: the last read when a read fails, else it fails (never the whole catalog). */
  async assortment(language: string): Promise<StoreAssortment> {
    return storeAssortment(
      this.storeKey(language),
      await this.getStore(language, true)
    )
  }

  private parse(key: string, body: unknown): CommercetoolsStoreApiResponse {
    const store = CommercetoolsStoreApiResponseSchema.parse(body)
    const channels = store.distributionChannels ?? []
    if (channels.length > 1) {
      this.logger.log(
        `commercetools Store "${key}" has ${channels.length} distribution channels; prices use the first, "${channels[0]!.id}".`
      )
    }
    return store
  }
}
