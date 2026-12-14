/**
 * Maintenance mode: every page answers 503 with Retry-After and a localized maintenance page; the bypass secret
 * opens the shop for one browser and leaves the address bar without it.
 */
import { test, expect } from '../../fixtures'
import {
  MAINTENANCE_PAGES,
  maintenanceHeading,
  pageLanguage,
  withBypass,
} from '../../helpers/maintenance'

test.describe('Maintenance mode', { tag: '@maintenance' }, () => {
  test(
    'a page answers 503 with Retry-After and the maintenance page',
    { tag: ['@desktop', '@no-device-set', '@unverified'] },
    async ({ page }) => {
      const response = await page.goto(MAINTENANCE_PAGES.en)

      expect(response?.status()).toBe(503)
      expect(response?.headers()['retry-after']).toBe('3600')
      await expect(maintenanceHeading(page)).toBeVisible()
    }
  )

  test(
    'a German page shows the maintenance page in German',
    { tag: ['@desktop', '@no-device-set', '@unverified'] },
    async ({ page }) => {
      const response = await page.goto(MAINTENANCE_PAGES.de)

      expect(response?.status()).toBe(503)
      await expect(maintenanceHeading(page, 'de-DE')).toBeVisible()
      await expect(pageLanguage(page)).toHaveAttribute('lang', 'de-DE')
    }
  )

  test(
    'the bypass secret opens the shop and leaves the address bar',
    { tag: ['@desktop', '@no-device-set', '@unverified'] },
    async ({ page }) => {
      const response = await page.goto(withBypass(MAINTENANCE_PAGES.en))

      expect(response?.status()).toBe(200)
      await expect(page).toHaveURL(MAINTENANCE_PAGES.en)
      await expect(maintenanceHeading(page)).toBeHidden()
      // The cookie, not the URL, keeps the shop open on the next page
      const next = await page.goto(MAINTENANCE_PAGES.other)
      expect(next?.status()).toBe(200)
    }
  )

  test(
    'a wrong bypass secret gets the maintenance page',
    { tag: ['@desktop', '@no-device-set', '@unverified'] },
    async ({ page }) => {
      const response = await page.goto(
        withBypass(MAINTENANCE_PAGES.en, 'wrong-secret')
      )

      expect(response?.status()).toBe(503)
      await expect(maintenanceHeading(page)).toBeVisible()
    }
  )
})
