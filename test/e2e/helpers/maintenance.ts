/**
 * Maintenance mode: the storefront on MAINTENANCE_APP_PORT runs with MAINTENANCE_MODE=true.
 */
import type { Page } from '@playwright/test'
import { E2E_MAINTENANCE_BYPASS_SECRET } from '../config'
import { t, type Locale } from '../journeys/support/i18n'

/**
 * Pages of the maintenance storefront's mock BFF that render when the shop is open. `en` is the default locale,
 * whose prefix next-intl redirects away (`localePrefix: 'as-needed'`), so its page has none and opens in English unless
 * the browser prefers another shop language (`localeDetection: true`).
 */
export const MAINTENANCE_PAGES = {
  en: '/p/blue-shirt',
  de: '/de/p/blaues-hemd',
  other: '/en/c/mens-shirts',
}

/** The maintenance page's headline in `locale`. */
export const maintenanceHeading = (page: Page, locale: Locale = 'en-US') =>
  page.getByRole('heading', {
    level: 1,
    name: t('maintenance.title', {}, locale),
  })

/** The page's language tag: `<html lang>`, the one element that carries it. */
export const pageLanguage = (page: Page) => page.locator('html')

/** `path` with the bypass secret, as an operator opens it once. */
export const withBypass = (
  path: string,
  secret = E2E_MAINTENANCE_BYPASS_SECRET
) => `${path}?maintenance_bypass=${encodeURIComponent(secret)}`
