import { Inject, Injectable, Logger } from '@nestjs/common'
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

function checkLanguages(keys: Record<string, string>): void {
  for (const language of Object.keys(keys)) {
    if (!I18N_CONFIG.supportedLocales.includes(language as SupportedLocale)) {
      throw new Error(
        `Unknown language "${language}". Languages: ${I18N_CONFIG.supportedLocales.join(', ')}.`
      )
    }
  }
}

/** `en-US:us-store,de-DE:eu-store` → `{ 'en-US': 'us-store', 'de-DE': 'eu-store' }` */
function parseEnv(raw: string): Record<string, string> {
  return Object.fromEntries(
    raw
      .split(',')
      .map((pair) => pair.split(':').map((part) => part.trim()))
      .filter(([language, key]) => language && key)
  )
}

/**
 * The commercetools Store per language: from the `storeKeys` option of the shop config, else from
 * COMMERCETOOLS_STORE_KEYS. A language with neither stops the BFF at start.
 */
export function resolveStoreKeys(
  option: unknown,
  env: string | undefined
): Record<SupportedLocale, string> {
  const fromOption = StoreKeysSchema.optional().parse(option) ?? {}
  const fromEnv = parseEnv(env ?? '')
  checkLanguages(fromOption)
  checkLanguages(fromEnv)
  return Object.fromEntries(
    I18N_CONFIG.supportedLocales.map((language) => {
      const key = fromOption[language] ?? fromEnv[language]
      if (!key) {
        throw new Error(
          `No commercetools Store for language "${language}": set storeKeys in the shop config's commerce options or COMMERCETOOLS_STORE_KEYS (e.g. en-US:us-store,de-DE:eu-store).`
        )
      }
      return [language, key]
    })
  ) as Record<SupportedLocale, string>
}

/** commercetools price selection: the query parameters that pick a variant's `price`. */
export interface PriceSelection {
  priceCurrency: string
  priceCountry: string
  /** The store's distribution channel, when it has one */
  priceChannel?: string
}

/** Each language's commercetools Store, read once per process; the store's channels are configured there only. */
@Injectable()
export class CommercetoolsStores {
  private readonly logger = new Logger(CommercetoolsStores.name)
  private readonly keys: Record<SupportedLocale, string>
  private readonly cache = new Map<
    string,
    Promise<CommercetoolsStoreApiResponse>
  >()

  constructor(
    @Inject(optionsToken(PORT)) options: IntegrationOptions,
    private readonly serverClientService: ServerClientService
  ) {
    this.keys = resolveStoreKeys(
      options.storeKeys,
      process.env.COMMERCETOOLS_STORE_KEYS
    )
  }

  storeKey(language: string): string {
    return (
      this.keys[language as SupportedLocale] ??
      this.keys[I18N_CONFIG.defaultLocale]
    )
  }

  /**
   * The language's store; one that cannot be read is logged, read again on the next call, and comes back
   * `undefined`, or throws when `required` (a write that would keep the missing channel).
   */
  async getStore(
    language: string,
    required = false
  ): Promise<CommercetoolsStoreApiResponse | undefined> {
    const key = this.storeKey(language)
    const store =
      this.cache.get(key) ??
      this.serverClientService
        .getClient()
        .stores()
        .withKey({ key })
        .get()
        .execute()
        .then(({ body }) => this.parse(key, body))
    this.cache.set(key, store)
    try {
      return await store
    } catch (err) {
      if (this.cache.get(key) === store) {
        this.cache.delete(key)
      }
      this.logger.warn(
        { err, ctStoreKey: key },
        `Failed to read commercetools Store "${key}".`
      )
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
