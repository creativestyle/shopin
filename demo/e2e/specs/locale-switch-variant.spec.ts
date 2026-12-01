/**
 * Locale switch on alt-provider pages resolves slugs against the correct catalog.
 *
 * The resolveLocalizedPath server action runs with variant context so slug resolution
 * uses the right X-Search-Provider header — the variant selected by the user's provider
 * cookie (`shopin-search`, as on the demo's /setup page), not the default catalog.
 * Variant dimensions exist only on the demo config (`npm run use demo`).
 *
 * Intended-correct:
 *   - Start on /en/p/red-shoes (alt catalog product, en slug)
 *   - Switch to German locale
 *   - resolveLocalizedPath server action runs with alt variant context
 *   - BFF request to /product/slug/red-shoes/page carries X-Search-Provider: algolia
 *   - Browser lands on /de/p/rote-schuhe (the German slug from alt catalog)
 *
 * Locale-switcher DOM: test/e2e/specs/variants/locale-switch-variant.spec.ts.
 *
 * Fixture setup:
 *   - ALT_PRODUCTS["red-shoes"].slugByLocale = { "en-US": "red-shoes", "de-DE": "rote-schuhe" }
 *   - DEFAULT_PRODUCTS has NO "red-shoes" entry → mock returns 404 for default catalog
 *   - This makes the wrong-backend resolution observable: final URL diverges from expected.
 */

import { test, expect } from '../../../test/e2e/fixtures'
import { setProviderCookie } from '../../../test/e2e/helpers'

test.describe('Locale switch on alt-provider page resolves correct catalog', () => {
    test.beforeEach(async ({ context }) => {
      await setProviderCookie(context, 'search', 'algolia')
    })

    test('locale switch on alt-catalog product page resolves to correct localized slug', async ({
      page,
    }) => {
      await page.goto('/en/p/red-shoes')
      await page.waitForLoadState('networkidle')

      // The trigger is an icon-only button scoped to the header
      const langTrigger = page
        .getByRole('banner')
        .getByRole('button', { name: 'Select language' })
      await langTrigger.click()

      // Options are role=option with nativeName text
      const deOption = page.getByRole('option', { name: 'Deutsch' })
      await deOption.waitFor({ state: 'visible', timeout: 10_000 })

      // Selection triggers window.location.assign (full navigation)
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle' }),
        deOption.click(),
      ])

      // INTENDED-CORRECT: land on the German alt-catalog slug
      expect(page.url()).toMatch(/\/de\/p\/rote-schuhe/)
      await expect(page.locator('html')).toHaveAttribute('lang', /^de/)
      await expect(page.getByRole('heading', { name: 'Rote Schuhe' })).toBeVisible()
    })
  }
)
