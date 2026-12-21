/**
 * Synthetic traffic and the analytics data layer, with the demo's tracking tags (the only config that renders
 * tags). Journey projects send the synthetic-traffic header on every request (playwright.config.ts).
 */

import { expect, test } from '../journeys/support/fixtures'
import { STOREFRONT_URL } from '../config'
import {
  ANALYTICS_EVENT,
  ANALYTICS_ID_COOKIE,
  consentToAnalytics,
} from '../journeys/support/cookies'
import {
  cookieValue,
  dataLayerEvents,
  openRoute,
} from '../journeys/support/pages'
import { ROUTES } from '../journeys/support/test-data'

const TAGS = ['@desktop', '@priority-medium', '@unverified']

test.describe('Synthetic traffic and the data layer', { tag: '@demo' }, () => {
  test(
    'a marked page view pushes nothing to the data layer, despite analytics consent',
    { tag: TAGS },
    async ({ page, context }) => {
      await consentToAnalytics(context, STOREFRONT_URL)

      await openRoute(page, ROUTES.home)

      // The tag clears its earlier id once the page decided it may not run
      await expect
        .poll(() => cookieValue(context, ANALYTICS_ID_COOKIE))
        .toBeUndefined()
      expect(await dataLayerEvents(page)).not.toContain(ANALYTICS_EVENT)
    }
  )

  test.describe('without the marker', () => {
    test.use({ extraHTTPHeaders: {} })

    test(
      'an unmarked page view with analytics consent pushes the analytics event',
      { tag: TAGS },
      async ({ page, context }) => {
        await consentToAnalytics(context, STOREFRONT_URL)

        await openRoute(page, ROUTES.home)

        await expect
          .poll(() => dataLayerEvents(page))
          .toContain(ANALYTICS_EVENT)
      }
    )
  })
})
