/**
 * Sorting a category: the sort menu offers only the orders every integration can sort by, and the control's
 * accessible name says both what it does and the order the list is in.
 */

import { DEFAULT_SORT_OPTION, VALID_SORT_OPTIONS } from '@config/constants'
import { expect, test } from '../support/fixtures'
import { t } from '../support/i18n'
import {
  categoryPage,
  openRoute,
  openSortMenu,
  productList,
  sortLabel,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

test.describe('Sorting', { tag: '@browse' }, () => {
  test(
    'the sort menu offers exactly the supported orders',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)
      await expect(productList.tiles(page)).not.toHaveCount(0)

      await openSortMenu(page)

      await expect(categoryPage.sortOptions(page)).toHaveText(
        VALID_SORT_OPTIONS.map(sortLabel)
      )
    }
  )

  test(
    'the sort control is named with its purpose and the current order',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)

      await expect(categoryPage.sortBy(page)).toHaveAccessibleName(
        t('productCollection.topbar.sortByValue', {
          value: sortLabel(DEFAULT_SORT_OPTION),
        })
      )
    }
  )
})
