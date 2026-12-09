/**
 * Payment failure and retry: a guest's payment declined on the test payment
 * page keeps the cart and addresses; a retry with another method places exactly
 * one order.
 */

import {
  choosePaymentMethodAndReview,
  ordersAfterSignIn,
  walkGuestCheckoutToReview,
} from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  atPath,
  checkoutPages,
  declineOnMockedPaymentPage,
  expectAddressesKept,
  expectOrderConfirmation,
  orderCompletePage,
  payOnMockedPaymentPage,
  placeOrder,
  readOneLineSummary,
  summaryTotal,
} from '../support/pages'
import {
  OTHER_PAYMENT_METHOD,
  PAYMENT_METHOD,
  ROUTES,
  TEST_DATA,
  uniqueEmail,
} from '../support/test-data'

test.describe('Payment failure', { tag: '@checkout' }, () => {
  test(
    'guest retries a declined payment with another method and gets one order',
    {
      tag: [
        '@desktop',
        '@priority-high',
        '@mock-only',
        '@places-order',
        '@unverified',
      ],
    },
    async ({ page, newAccount }) => {
      const email = uniqueEmail('payment-retry')

      await walkGuestCheckoutToReview(page, {
        email,
        paymentMethod: PAYMENT_METHOD,
      })
      const { itemName, total } = await readOneLineSummary(page)

      await placeOrder(page)
      await declineOnMockedPaymentPage(page)

      await expect(checkoutPages.paymentFailedMessage(page)).toBeVisible()
      await expect(checkoutPages.orderSummaryItems(page)).toHaveCount(1)
      await expect(checkoutPages.orderSummaryItems(page)).toHaveText(itemName)
      await expect(
        summaryTotal(checkoutPages.orderSummary(page), total)
      ).toBeVisible()
      await expectAddressesKept(page)
      await expect(
        checkoutPages.doneStepDetail(
          page,
          'deliveryMethod',
          TEST_DATA.deliveryMethod.option
        )
      ).toBeVisible()
      await expect(
        checkoutPages.doneStepDetail(page, 'payment', PAYMENT_METHOD)
      ).toBeVisible()

      await checkoutPages.editStep(page, 'payment').click()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('payment')))
      await expect(
        checkoutPages.paymentMethod(page, PAYMENT_METHOD)
      ).toBeChecked()
      await choosePaymentMethodAndReview(page, OTHER_PAYMENT_METHOD)
      await expect(
        checkoutPages.doneStepDetail(page, 'payment', OTHER_PAYMENT_METHOD)
      ).toBeVisible()
      await expect(checkoutPages.orderSummaryItems(page)).toHaveText(itemName)
      await expectAddressesKept(page)

      await placeOrder(page)
      await payOnMockedPaymentPage(page)

      const orderNumber = await expectOrderConfirmation(page, {
        email,
        itemName,
        total,
        paymentMethod: OTHER_PAYMENT_METHOD,
      })
      await expect(orderCompletePage.detail(page, PAYMENT_METHOD)).toHaveCount(
        0
      )

      const { orders, total: orderCount } = await ordersAfterSignIn(
        page,
        newAccount
      )
      expect(
        orders.map((order) => order.orderNumber),
        "the guest session's orders"
      ).toEqual([orderNumber])
      expect(orderCount, "the guest session's order count").toBe(1)
    }
  )
})
