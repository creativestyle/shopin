/**
 * Order summary: the "more products" control beside the checkout steps goes
 * once every line was in view, and a product name on the order confirmation
 * opens that product's page.
 */

import {
  addProductToCart,
  placeOrderToPaymentPage,
  setProductStock,
} from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  cartLines,
  checkoutPages,
  expectProductPage,
  findProductUrl,
  findProductUrls,
  openRoute,
  orderCompletePage,
  payOnDemoPaymentPage,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

test.describe('Order summary', { tag: '@checkout' }, () => {
  test(
    'the "more products" control goes once every line was in view and stays gone after scrolling back up',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      for (const href of await findProductUrls(page, 4)) {
        await addProductToCart(page, href)
      }
      await openRoute(page, ROUTES.checkoutStep('billing'))

      const items = checkoutPages.orderSummaryItems(page)
      await expect(items).toHaveCount(2)
      const [topName] = await items.allInnerTexts()
      const topItem = cartLines.product(
        checkoutPages.orderSummary(page),
        topName
      )
      await checkoutPages.showMoreItems(page, 2).click()
      await expect(items).toHaveCount(4)

      await checkoutPages.scrollToLastItem(page).click()
      await expect(topItem).not.toBeInViewport()
      await expect(checkoutPages.scrollToLastItem(page)).toBeHidden()

      await topItem.scrollIntoViewIfNeeded()
      await expect(topItem).toBeInViewport()
      await expect(checkoutPages.scrollToLastItem(page)).toBeHidden()
    }
  )

  test(
    "a product name on the order confirmation opens that product's page",
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-medium',
        '@mock-psp',
        '@places-order',
        '@unverified',
      ],
    },
    async ({ page }) => {
      // The mock keeps the slug of few products in the cart; this is one of them
      const href = ROUTES.partlySoldOutProduct ?? (await findProductUrl(page))
      if (TEST_DATA.partlySoldOutProductPath) {
        // Plenty: the desktop and phone runs share this stock and can overlap
        await setProductStock(page, TEST_DATA.partlySoldOutProductPath, 100)
      }
      await addProductToCart(page, href)
      await placeOrderToPaymentPage(page, { keepCart: true })
      await payOnDemoPaymentPage(page)

      await expect(orderCompletePage.heading(page)).toBeVisible()
      await expect(orderCompletePage.items(page)).toHaveCount(1)
      await orderCompletePage.items(page).click()

      await expectProductPage(page, href)
    }
  )
})
