import { I18N_CONFIG } from '@config/constants'
import { LanguageTagUtils } from './language-tag-utils'

/**
 * Resolve a value from a localized string map (Record<string, string>).
 * Tries: exact language → its base language (de-DE → de) → fallback language and its base → first available key.
 */
export function getLocalizedString(
  localizedValue: Record<string, string> | undefined,
  currentLanguage: string
): string | undefined {
  if (!localizedValue) {
    return undefined
  }

  const fallback = I18N_CONFIG.defaultLocale
  return (
    localizedValue[currentLanguage] ??
    localizedValue[LanguageTagUtils.getBaseLanguage(currentLanguage)] ??
    localizedValue[fallback] ??
    localizedValue[LanguageTagUtils.getBaseLanguage(fallback)] ??
    Object.values(localizedValue)[0]
  )
}
