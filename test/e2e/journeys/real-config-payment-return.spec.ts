/**
 * Payment by redirect and return on the committed shop config (its mock psp): checkout hands the shopper to the
 * payment integration's page, and the one return route shows what the payment integration says.
 */

import { placeOrderToPaymentPage } from './support/checkout'
import { expect, test } from './support/fixtures'
import {
  atPath,
  checkoutPages,
  demoPaymentPage,
  orderCompletePage,
} from './support/pages'
import { ROUTES } from './support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']
const PLACES_ORDER = [...TAGS, '@places-order']

test.describe('Payment return', { tag: ['@checkout', '@mock-psp'] }, () => {
  test(
    'a paid payment shows the order confirmation',
    { tag: PLACES_ORDER },
    async ({ page }) => {
      await placeOrderToPaymentPage(page)

      await demoPaymentPage.payNow(page).click()

      await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete))
      await expect(orderCompletePage.heading(page)).toBeVisible()
    }
  )

  test(
    'a pending payment says it is being processed, then shows the confirmation',
    { tag: PLACES_ORDER },
    async ({ page }) => {
      await placeOrderToPaymentPage(page)

      await demoPaymentPage.payConfirmedLater(page).click()

      await expect(checkoutPages.paymentPending(page)).toBeVisible()
      await expect(checkoutPages.paymentFailedMessage(page)).toHaveCount(0)
      await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete), {
        // the mock psp confirms 3 s later, the return page asks every 2 s
        timeout: 15_000,
      })
      await expect(orderCompletePage.heading(page)).toBeVisible()
    }
  )

  test(
    'a failed payment returns to the payment step with a message',
    { tag: TAGS },
    async ({ page }) => {
      await placeOrderToPaymentPage(page)

      await demoPaymentPage.fail(page).click()

      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('payment')))
      await expect(checkoutPages.paymentFailedMessage(page)).toBeVisible()
    }
  )

  test(
    'a cancelled payment returns to the payment step with a message',
    { tag: TAGS },
    async ({ page }) => {
      await placeOrderToPaymentPage(page)

      await demoPaymentPage.cancel(page).click()

      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('payment')))
      await expect(checkoutPages.paymentFailedMessage(page)).toBeVisible()
    }
  )

  test(
    'the message of a failed payment survives a reload and its link leads to the cart',
    { tag: TAGS },
    async ({ page }) => {
      await placeOrderToPaymentPage(page)
      await demoPaymentPage.fail(page).click()
      await expect(checkoutPages.paymentFailedMessage(page)).toBeVisible()

      await page.reload()
      await expect(checkoutPages.paymentFailedMessage(page)).toBeVisible()

      await checkoutPages.paymentFailedCartLink(page).click()
      await expect(page).toHaveURL(atPath(ROUTES.cart))
    }
  )
})
