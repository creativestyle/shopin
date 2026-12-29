/**
 * What the browser keeps before the shopper answers the consent banner: nothing personal and no tracking id.
 */

import { expect, test } from '../support/fixtures'
import { openAndAwaitHeaderQueries, storedNames } from '../support/pages'
import { ROUTES } from '../support/test-data'

/** All a visit may store before consent. A new name goes into SECURITY.md as well. */
const ALLOWED_BEFORE_CONSENT = [
  // The page's language, when it is not the browser's
  'cookie NEXT_LOCALE',
  // A random id per tab that ties the shopper's requests to log lines
  'sessionStorage correlationId',
]

test.describe('Privacy', { tag: '@privacy' }, () => {
  test.use({
    // A first visit: no consent answered yet
    storageState: { cookies: [], origins: [] },
    // Synthetic traffic never passes the consent gate, which would hide a tag that ignores consent
    extraHTTPHeaders: {},
  })

  test(
    'a first visit stores nothing personal and no tracking id before consent',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      await openAndAwaitHeaderQueries(page, ROUTES.home)
      await openAndAwaitHeaderQueries(page, ROUTES.discountedProduct)

      const unlisted = (await storedNames(page)).filter(
        (name) => !ALLOWED_BEFORE_CONSENT.includes(name)
      )
      expect(unlisted, 'stored before consent').toEqual([])
    }
  )
})
