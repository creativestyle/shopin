/**
 * One storefront, two listed sites (SITE_URLS in stack/start-stack.ts): each
 * host gets its own canonical URLs, and a forged x-forwarded-host picks none.
 */

import { SECOND_SITE_URL, STOREFRONT_URL, USES_EXTERNAL_STACK } from '../config'
import { journeyStorageState } from '../journeys/support/cookies'
import { expect, test } from '../journeys/support/fixtures'
import {
  layout,
  onOrigin,
  openForwardedFor,
  openRoute,
} from '../journeys/support/pages'
import { FORGED_HOST, ROUTES } from '../journeys/support/test-data'

const TAGS = ['@desktop', '@priority-high', '@unverified']

test.describe('Site URLs per host', { tag: '@smoke' }, () => {
  test.skip(
    USES_EXTERNAL_STACK,
    'the second site is listed by the local stack only'
  )

  test(
    'the second listed host gets canonical URLs of its own',
    { tag: TAGS },
    async ({ page }) => {
      await page
        .context()
        .addCookies(journeyStorageState(SECOND_SITE_URL).cookies)
      await openRoute(page, `${SECOND_SITE_URL}${ROUTES.home}`)

      await expect(layout.canonical(page)).toHaveAttribute(
        'href',
        onOrigin(SECOND_SITE_URL)
      )
    }
  )

  test(
    'a forged x-forwarded-host keeps the default site and sends no Link header',
    { tag: TAGS },
    async ({ page }) => {
      const headers = await openForwardedFor(page, ROUTES.home, FORGED_HOST)

      expect(headers.link).toBeUndefined()
      await expect(layout.canonical(page)).toHaveAttribute(
        'href',
        onOrigin(STOREFRONT_URL)
      )
    }
  )
})
