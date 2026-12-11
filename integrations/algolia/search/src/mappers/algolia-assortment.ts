import { LanguageTagUtils } from '@core/i18n'
import {
  isInStoreAssortment,
  type StoreProductSelection,
} from '@core/contracts/product/store-assortment'

/** Record attribute the sync writes: the language keys (e.g. `de_DE`) whose store does not sell the product. */
export const OUT_OF_ASSORTMENT_ATTR = 'outOfAssortmentLanguages'

/** Hides products the language's store does not sell; negative, so records without the attribute still match. */
export function buildAlgoliaAssortmentFilter(language: string): string[] {
  return [
    `${OUT_OF_ASSORTMENT_ATTR}:-${LanguageTagUtils.toUnderscoreKey(language)}`,
  ]
}

/** The language keys whose store (by its selections) does not sell the product. */
export function outOfAssortmentLanguages(
  selectionsByLanguage: Readonly<Record<string, StoreProductSelection[]>>,
  productId: string
): string[] {
  return Object.entries(selectionsByLanguage)
    .filter(([, selections]) => !isInStoreAssortment(selections, productId))
    .map(([language]) => LanguageTagUtils.toUnderscoreKey(language))
}

const STORE_KEYS_HINT =
  "Set storeKeys in the shop config's commercetools commerce options, COMMERCETOOLS_STORE_KEYS or --store-keys, e.g. en-US:us-store,de-DE:eu-store."

/** `en-US:us-store,de-DE:eu-store` → `{ 'en-US': 'us-store', … }`; `source` names it in errors. */
export function parseStoreKeyPairs(
  raw: string | undefined,
  source: string
): Record<string, string> {
  const keys: Record<string, string> = {}
  for (const pair of (raw ?? '').split(',').map((p) => p.trim())) {
    if (!pair) {
      continue
    }
    const parts = pair.split(':').map((part) => part.trim())
    if (parts.length !== 2 || !parts.every(Boolean)) {
      throw new Error(
        `${source}: "${pair}" is not language:storeKey. ${STORE_KEYS_HINT}`
      )
    }
    if (keys[parts[0]]) {
      throw new Error(
        `${source}: "${parts[0]}" is given twice. ${STORE_KEYS_HINT}`
      )
    }
    keys[parts[0]] = parts[1]
  }
  return keys
}

/** The storeKeys of the shop config's commercetools commerce choice (one choice or a list); none without it. */
export function shopConfigStoreKeys(config: unknown): Record<string, string> {
  const commerce = (config as { commerce?: unknown } | undefined)?.commerce
  const choice = [commerce]
    .flat()
    .find(
      (c): c is { use: string; options?: { storeKeys?: unknown } } =>
        typeof c === 'object' &&
        c !== null &&
        (c as { use?: unknown }).use === 'commercetools'
    )
  const storeKeys = choice?.options?.storeKeys
  if (storeKeys === undefined) {
    return {}
  }
  if (
    typeof storeKeys !== 'object' ||
    storeKeys === null ||
    Array.isArray(storeKeys) ||
    !Object.values(storeKeys).every((key) => typeof key === 'string' && key)
  ) {
    throw new Error(
      "storeKeys in the shop config's commerce options must be { language: storeKey }, e.g. { 'en-US': 'us-store' }."
    )
  }
  return storeKeys as Record<string, string>
}

/** Each language's store key: the --store-keys flag, else the shop config's storeKeys, else COMMERCETOOLS_STORE_KEYS; throws when a language has none. */
export function resolveStoreKeys(
  sources: {
    flag?: string
    shopConfig: Record<string, string>
    env?: string
  },
  languages: readonly string[]
): Record<string, string> {
  const flag = parseStoreKeyPairs(sources.flag, '--store-keys')
  const env = parseStoreKeyPairs(sources.env, 'COMMERCETOOLS_STORE_KEYS')
  const keys = Object.fromEntries(
    languages.flatMap((language) => {
      const key =
        flag[language] ?? sources.shopConfig[language] ?? env[language]
      return key ? [[language, key]] : []
    })
  )
  const missing = languages.filter((language) => !keys[language])
  if (missing.length > 0) {
    throw new Error(
      `No commercetools Store for ${missing.join(', ')}, so the sync cannot apply its Product Selections. ${STORE_KEYS_HINT}`
    )
  }
  return keys
}
