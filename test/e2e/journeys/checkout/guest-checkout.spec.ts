/**
 * Guest checkout: a one-line cart walked through every checkout step, paid on
 * the test payment page, ending on the order confirmation with an empty cart.
 */

import { walkGuestCheckoutToReview } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  cartPage,
  expectOrderConfirmation,
  openRoute,
  payOnDemoPaymentPage,
  placeOrder,
  readOneLineSummary,
} from '../support/pages'
import { PAYMENT_METHOD, ROUTES, uniqueEmail } from '../support/test-data'

test.describe('Guest checkout', { tag: ['@checkout', '@mock-psp'] }, () => {
  test(
    'guest checks out a one-line cart and sees the order confirmation',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-critical',
        '@places-order',
        '@webkit',
        '@unverified',
      ],
    },
    async ({ page }) => {
      const email = uniqueEmail('guest-checkout')

      await walkGuestCheckoutToReview(page, {
        email,
        paymentMethod: PAYMENT_METHOD,
      })

      const { itemName, total } = await readOneLineSummary(page)

      await placeOrder(page)
      await payOnDemoPaymentPage(page)

      await expectOrderConfirmation(page, {
        email,
        itemName,
        total,
        paymentMethod: PAYMENT_METHOD,
      })

      await openRoute(page, ROUTES.cart)
      await expect(cartPage.heading(page, 0)).toBeVisible()
      await expect(cartPage.emptyMessage(page)).toBeVisible()
    }
  )
})
