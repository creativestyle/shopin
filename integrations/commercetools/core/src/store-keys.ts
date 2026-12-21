import { I18N_CONFIG, type SupportedLocale } from '@config/constants'
import { z } from 'zod'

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
