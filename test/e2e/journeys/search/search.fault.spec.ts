/**
 * The header search the BFF fails, forced through the fault proxy: it says the
 * results could not be loaded, without technical detail, and suggests products
 * once the BFF answers and the shopper retries.
 */

import { expect, test } from '../support/fixtures'
import {
  expectNoTechnicalDetail,
  openRoute,
  openSearch,
  searchPopup,
  typeInSearch,
} from '../support/pages'
import { BFF_ROUTES, ROUTES, TEST_DATA } from '../support/test-data'

const TAGS = ['@desktop', '@priority-high', '@unverified']

test.describe('Search the BFF fails', { tag: '@search' }, () => {
  test(
    'the header search says its results could not be loaded and suggests products once the BFF answers and the shopper retries',
    { tag: TAGS },
    async ({ page, faults }) => {
      await faults.fail(BFF_ROUTES.productSearch)
      await openRoute(page, ROUTES.home)
      await openSearch(page)

      await typeInSearch(page, TEST_DATA.searchTerm)

      await expect(searchPopup.loadError(page)).toBeVisible()
      await expect(searchPopup.products(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await searchPopup.retry(page).click()
      await expect(searchPopup.products(page)).not.toHaveCount(0)
      await expect(searchPopup.loadError(page)).toHaveCount(0)
    }
  )
})
