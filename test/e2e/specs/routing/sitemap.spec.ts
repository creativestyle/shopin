/**
 * /sitemap.xml on each host of SITE_URLS: absolute URLs of that host only, in
 * both languages, with the categories, products and content pages, and without
 * the pages that must not be indexed, though the footer links them.
 */

import { APP_BASE, SECOND_APP_BASE } from '../../config'
import { test, expect } from '../../fixtures'
import {
  INDEXABLE_PATHS,
  serveFooter,
  SITEMAP_FOOTER,
  sitemapUrls,
} from '../../helpers/sitemap'
import { localePath } from '../../journeys/support/i18n'

const TAGS = ['@desktop', '@no-device-set', '@unverified']

test.describe('Sitemap', { tag: TAGS }, () => {
  test.beforeEach(() => serveFooter(SITEMAP_FOOTER))
  test.afterEach(() => serveFooter())

  for (const site of [APP_BASE, SECOND_APP_BASE]) {
    test(`on ${site} lists that host's indexable pages and nothing else`, async ({
      request,
    }) => {
      const expected = INDEXABLE_PATHS.flatMap((path) => [
        `${site}${localePath(path, 'en-US')}`,
        `${site}${localePath(path, 'de-DE')}`,
      ])

      expect(await sitemapUrls(request, site)).toEqual(expected.sort())
    })
  }
})
