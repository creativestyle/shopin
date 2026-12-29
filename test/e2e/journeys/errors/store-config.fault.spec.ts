/**
 * The store config failing while the storefront has no cached one, as right
 * after a deploy: no page can be built, so the shopper gets the site error page
 * (app/global-error.tsx) without technical detail, and the shop once the BFF
 * answers. Its retry and its language are known defects.
 */

import { expect, test } from '../support/fixtures'
import {
  expectNoTechnicalDetail,
  expectSiteErrorPageTranslated,
  expireStorefrontCache,
  mainNavigation,
  openSiteErrorPage,
  retrySiteErrorPage,
} from '../support/pages'
import { OTHER_LOCALE } from '../support/i18n'
import { BFF_ROUTES, ROUTES } from '../support/test-data'

const TAGS = ['@desktop', '@priority-high', '@unverified']

test.describe(
  'Store config failing on a cold cache',
  { tag: '@errors' },
  () => {
    test.beforeEach(async ({ request, faults }) => {
      // The fault first: a render still in flight must not cache a good answer in between
      await faults.fail(BFF_ROUTES.storeConfig)
      await expireStorefrontCache(request, { everything: true })
    })

    test(
      'a page shows the site error page without technical detail, and itself once the BFF answers and the shopper reloads',
      { tag: TAGS },
      async ({ page, faults }) => {
        await openSiteErrorPage(page, ROUTES.home)
        expect(
          await faults.totalHits(),
          'store config requests'
        ).toBeGreaterThan(0)
        await expectNoTechnicalDetail(page, 500)

        await faults.reset()
        await page.reload()
        await expect(mainNavigation.logo(page)).toBeVisible()
      }
    )

    test(
      'the retry of the site error page shows the page once the BFF answers',
      {
        tag: TAGS,
        annotation: {
          type: 'issue',
          description: 'https://github.com/creativestyle/shopin/issues/773',
        },
      },
      async ({ page, faults }) => {
        await openSiteErrorPage(page, ROUTES.home)
        // Only from here: a broken setup is not the known defect
        test.fail(
          true,
          'app/global-error.tsx retries with reset(), which renders the failed answer again without asking the server'
        )

        await faults.reset()
        await retrySiteErrorPage(page)
      }
    )

    test(
      'the site error page is in the language of the shop',
      {
        tag: TAGS,
        annotation: {
          type: 'issue',
          description: 'https://github.com/creativestyle/shopin/issues/774',
        },
      },
      async ({ page }) => {
        // The other language, so that a run in English checks German
        await openSiteErrorPage(page, ROUTES.otherLocale.homeLink)
        test.fail(
          OTHER_LOCALE !== 'en-US',
          'app/global-error.tsx is hard-coded English'
        )

        await expectSiteErrorPageTranslated(page, OTHER_LOCALE)
      }
    )
  }
)
