/**
 * The HTML the server sends for the storefront's main pages, against the HTML
 * standard. One width: the server sends the same document to every device.
 * Validator rules turned off are listed with their reason in HTML_RULES_OFF.
 */

import {
  CHECKED_PAGES,
  expectValidHtml,
} from '../journeys/support/accessibility'
import { test } from '../journeys/support/fixtures'

const TAGS = ['@desktop', '@priority-high', '@unverified']

test.describe('Valid HTML', { tag: '@smoke' }, () => {
  for (const [name, open] of Object.entries(CHECKED_PAGES)) {
    test(name, { tag: TAGS }, async ({ page }) => {
      await open(page)

      await expectValidHtml(page, name)
    })
  }
})
