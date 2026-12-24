/**
 * Refining search results while the search answers slowly: a second change
 * made before the first one's results are in keeps the first.
 */

import { expect, test } from '../support/fixtures'
import {
  categoryPage,
  openRoute,
  productList,
  tickFacetOptions,
  withFilterValueCount,
} from '../support/pages'
import { BFF_ROUTES, ROUTES, TEST_DATA } from '../support/test-data'

test.describe(
  'Refining search results on a slow search',
  { tag: '@search' },
  () => {
    test(
      'two options ticked before the first one’s results are in are both applied',
      { tag: ['@desktop', '@priority-medium', '@unverified'] },
      async ({ page, faults }) => {
        const { term, filter, otherOption } = TEST_DATA.refinableSearch
        await openRoute(page, ROUTES.search(term))
        await expect(productList.tiles(page)).not.toHaveCount(0)
        await faults.delay(BFF_ROUTES.productSearch, 1500)

        await tickFacetOptions(page, filter.facet, [filter.option, otherOption])

        // The URL changes once the results are in: both, not the second alone
        await expect(page).toHaveURL(withFilterValueCount(2))
        await expect(
          categoryPage.activeFilter(page, filter.facet, filter.option)
        ).toBeVisible()
        await expect(
          categoryPage.activeFilter(page, filter.facet, otherOption)
        ).toBeVisible()
      }
    )
  }
)
