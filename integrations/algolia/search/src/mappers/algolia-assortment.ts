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
  'Set COMMERCETOOLS_STORE_KEYS or pass --store-keys, e.g. en-US:us-store,de-DE:eu-store.'

/** `en-US:us-store,de-DE:eu-store` → each language's store key; throws on a malformed pair or a language without one. */
export function parseStoreKeys(
  raw: string | undefined,
  languages: readonly string[]
): Record<string, string> {
  const keys: Record<string, string> = {}
  for (const pair of (raw ?? '').split(',').map((p) => p.trim())) {
    if (!pair) {
      continue
    }
    const parts = pair.split(':').map((part) => part.trim())
    if (parts.length !== 2 || !parts.every(Boolean)) {
      throw new Error(
        `Store keys: "${pair}" is not language:storeKey. ${STORE_KEYS_HINT}`
      )
    }
    if (keys[parts[0]]) {
      throw new Error(
        `Store keys: "${parts[0]}" is given twice. ${STORE_KEYS_HINT}`
      )
    }
    keys[parts[0]] = parts[1]
  }
  const missing = languages.filter((language) => !keys[language])
  if (missing.length > 0) {
    throw new Error(
      `No commercetools Store for ${missing.join(', ')}, so the sync cannot apply its Product Selections. ${STORE_KEYS_HINT}`
    )
  }
  return keys
}
