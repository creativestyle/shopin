/**
 * Add to cart from a product page opened by its plain URL (a shared link, a
 * breadcrumb), where no variant was chosen: the cart gets the variant the page
 * shows and the confirmation opens.
 */

import { expect, test } from '../support/fixtures'
import { addToBasket, addToCartDialog, openRoute } from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

test.describe('Add to cart', { tag: '@cart' }, () => {
  test(
    'adds the variant a product page shows when none was chosen',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      test.skip(
        !TEST_DATA.multiVariantProduct,
        'the test data names no product with several variants'
      )

      await openRoute(page, ROUTES.multiVariantProduct!)
      await addToBasket(page, TEST_DATA.multiVariantProduct!.shownVariantId)

      await expect(addToCartDialog.dialog(page, 1)).toBeVisible()
    }
  )
})
