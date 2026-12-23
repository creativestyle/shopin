import type { useTranslations } from 'next-intl'
import type { StoreConfigResponse } from '@core/contracts/store-config/store-config'

/**
 * Gets the translated label for a country code
 * @param country - Two-letter country code (e.g., 'PL', 'DE')
 * @param tCommon - Translation function from useTranslations('common')
 * @returns Translated country name
 */
export function getCountryLabel(
  country: string,
  tCommon: ReturnType<typeof useTranslations<'common'>>
): string {
  const key = `countries.${country}` as Parameters<typeof tCommon>[0]
  return tCommon(key)
}

/** Whether the shop offers sign-in. A store config cached before the BFF answered `signIn` has none: sign-in stays. */
export function offersSignIn(
  storeConfig: Pick<StoreConfigResponse, 'signIn'>
): boolean {
  return storeConfig.signIn !== false
}
