/**
 * Sorting a category or search results: the sort menu offers only the orders the listing can sort by (best match
 * only on search, where there is a query to match; best-selling only on a category whose integration sorts by it),
 * and the control's accessible name says both what it does and the order the list is in, the listing's default at
 * first.
 */

import {
  SORT_OPTIONS_BY_LISTING,
  defaultSort,
  type Listing,
  type ListingSortOption,
} from '@config/constants'
import { offeredSorts } from '@core/contracts/product-collection/product-collection-page'
import { expect, test } from '../support/fixtures'
import { t } from '../support/i18n'
import {
  categoryPage,
  openRoute,
  openSortMenu,
  productList,
  sortLabel,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

const LISTING_ROUTES: Record<Listing, string> = {
  category: ROUTES.category,
  search: ROUTES.search(TEST_DATA.searchTerm),
}

const OFFERED_SORTS: Record<Listing, readonly ListingSortOption[]> = {
  category: offeredSorts('category', TEST_DATA.optionalSorts),
  search: SORT_OPTIONS_BY_LISTING.search,
}

test.describe('Sorting', { tag: '@browse' }, () => {
  for (const [listing, route] of Object.entries(LISTING_ROUTES) as Array<
    [Listing, string]
  >) {
    test(
      `the ${listing} sort menu offers exactly the orders a ${listing} supports`,
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await openRoute(page, route)
        await expect(productList.tiles(page)).not.toHaveCount(0)

        await openSortMenu(page)

        await expect(categoryPage.sortOptions(page)).toHaveText(
          OFFERED_SORTS[listing].map(sortLabel)
        )
      }
    )

    test(
      `the ${listing} sort control is named with its purpose and the ${listing}'s default order`,
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await openRoute(page, route)

        await expect(categoryPage.sortBy(page)).toHaveAccessibleName(
          t('productCollection.topbar.sortByValue', {
            value: sortLabel(defaultSort(listing)),
          })
        )
      }
    )
  }
})
