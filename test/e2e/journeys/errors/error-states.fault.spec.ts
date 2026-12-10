/**
 * Error states of a failing backend, forced through the fault proxy: a failed
 * category request, an order the BFF cannot place yet after payment, and a BFF
 * that closes every connection unanswered. The shopper sees a translated
 * message without technical detail, and the shop works again once the backend
 * answers.
 */

import { prepareCheckout, startPaymentThroughBff } from '../support/checkout'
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
  retryWithoutReload,
  storefrontStatus,
} from '../support/pages'
import { BFF_ROUTES, ROUTES } from '../support/test-data'

test.describe('Error states: a failing backend', { tag: '@errors' }, () => {
  test(
    'a category whose data request fails shows a message without technical detail, and lists its products once it answers and the shopper retries',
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
      await retryWithoutReload(page, productList.tiles(page))
      await expect(errorState.message(page)).toHaveCount(0)
    }
  )

  test(
    'a paid payment whose order the BFF cannot place yet shows only the translated message, and is placed once it answers',
    { tag: ['@desktop', '@priority-critical', '@unverified'] },
    async ({ page, faults }) => {
      await prepareCheckout(page)
      const paymentId = await startPaymentThroughBff(page)
      await faults.fail(BFF_ROUTES.paymentReturn, { method: 'POST' })

      // The mock provider's pay link returns with result=paid
      await openRoute(page, `${ROUTES.paymentReturn(paymentId)}&result=paid`)

      // The text reads the same before any answer: wait until the page has handled the failure
      await expect.poll(() => faults.totalHits()).toBeGreaterThan(0)
      await expect(checkoutPages.paymentProcessing(page)).toHaveAttribute(
        'aria-busy',
        'false'
      )
      await expect(checkoutPages.paymentProcessing(page)).toBeVisible()
      await expectNoTechnicalDetail(page, 500)

      // The return page asks again every 2 s
      await faults.reset()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete), {
        timeout: 15_000,
      })
      await expect(orderCompletePage.heading(page)).toBeVisible()
      await expect(orderCompletePage.orderNumber(page)).toBeVisible()
    }
  )

  test(
    'with every BFF connection dropped a product page shows a message instead of failing, and shows the product once the BFF is back and the shopper retries',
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
      await retryWithoutReload(page, productPage.addToBasket(page))
      await expect(errorState.message(page)).toHaveCount(0)
    }
  )
})
