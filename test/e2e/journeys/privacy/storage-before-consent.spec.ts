/**
 * What the browser keeps before the shopper answers the consent banner: nothing personal and no tracking id.
 */

import { STORED_WITHOUT_CONSENT } from '../support/cookies'
import { test } from '../support/fixtures'
import {
  expectNothingStoredBut,
  openAndAwaitHeaderQueries,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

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

      await expectNothingStoredBut(page, STORED_WITHOUT_CONSENT)
    }
  )
})
