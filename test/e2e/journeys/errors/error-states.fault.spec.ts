/**
 * Error states of a failing backend, forced through the fault proxy: a failed
 * category request, an order that cannot be created after payment, and a BFF
 * that closes every connection unanswered. The shopper sees a translated
 * message without technical detail, and the shop works again once the backend
 * answers.
 */

import { payThroughBff, prepareCheckout } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  atPath,
  checkoutPages,
  errorState,
  expectNoTechnicalDetail,
  expireStorefrontCache,
  openRoute,
  orderCompletePage,
  productList,
  productPage,
  storefrontStatus,
} from '../support/pages'
import { BFF_ROUTES, PLACEHOLDER_IDS, ROUTES } from '../support/test-data'

test.describe('Error states: a failing backend', { tag: '@errors' }, () => {
  test(
    'a category whose data request fails shows a message without technical detail, and lists its products once it answers',
    {
      tag: ['@desktop', '@priority-high', '@unverified'],
      annotation: {
        type: 'issue',
        description: 'https://github.com/creativestyle/shopin/issues/574',
      },
    },
    async ({ page, request, faults }) => {
      // The storefront would serve the category's earlier answer from its cache
      await expireStorefrontCache(request)
      await faults.fail(BFF_ROUTES.productCollection)

      await openRoute(page, ROUTES.category, { heading: false })

      await expect(errorState.message(page)).toBeVisible()
      await expect(productList.tiles(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await page.reload()
      await expect(productList.tiles(page)).not.toHaveCount(0)
      await expect(errorState.message(page)).toHaveCount(0)
    }
  )

  test(
    'an order that cannot be created after payment shows only the translated message, and a retry places it',
    { tag: ['@desktop', '@priority-critical', '@places-order', '@unverified'] },
    async ({ page, faults }) => {
      await prepareCheckout(page)
      await payThroughBff(page)
      await faults.fail(BFF_ROUTES.order, { method: 'POST' })

      await openRoute(page, ROUTES.paymentSuccess(PLACEHOLDER_IDS.payment))

      await expect(checkoutPages.orderCreationError(page)).toBeVisible()
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await checkoutPages.retryOrder(page).click()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete))
      await expect(orderCompletePage.heading(page)).toBeVisible()
      await expect(orderCompletePage.orderNumber(page)).toBeVisible()
    }
  )

  test(
    'with every BFF connection dropped a product page shows a message instead of failing, and the storefront serves it once the BFF is back',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, request, faults }) => {
      // The layout's store config stays cached, as on a running shop; only the product data is fetched again
      expect(await storefrontStatus(request, ROUTES.discountedProduct)).toBe(
        200
      )
      await expireStorefrontCache(request)
      await faults.drop(BFF_ROUTES.all)

      await openRoute(page, ROUTES.discountedProduct, { heading: false })

      await expect(errorState.message(page)).toBeVisible()
      await expect(productPage.addToBasket(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page)

      await faults.reset()
      await openRoute(page, ROUTES.discountedProduct)
      await expect(productPage.addToBasket(page)).toBeVisible()
    }
  )
})
