/**
 * Payment failure and retry: a guest's payment declined on the test payment
 * page brings them back to the payment step with the cart and addresses kept; a
 * retry with another method shows its confirmation and, with sign-in, the
 * guest's orders hold exactly that one.
 */

import {
  declineThenPayWithOtherMethod,
  ordersAfterSignIn,
} from '../support/checkout'
import { expect, test } from '../support/fixtures'
import { expectOrderConfirmation, orderCompletePage } from '../support/pages'
import {
  OTHER_PAYMENT_METHOD,
  PAYMENT_METHOD,
  uniqueEmail,
} from '../support/test-data'

test.describe('Payment failure', { tag: ['@checkout', '@mock-psp'] }, () => {
  test(
    'guest retries a declined payment with another method and sees its confirmation',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-high',
        '@mock-only',
        '@places-order',
        '@unverified',
      ],
    },
    async ({ page }) => {
      const email = uniqueEmail('payment-retry')

      const { itemName, total } = await declineThenPayWithOtherMethod(
        page,
        email
      )

      await expectOrderConfirmation(page, {
        email,
        itemName,
        total,
        paymentMethod: OTHER_PAYMENT_METHOD,
      })
      await expect(orderCompletePage.detail(page, PAYMENT_METHOD)).toHaveCount(
        0
      )
    }
  )

  test(
    'guest retries a declined payment with another method and gets one order',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-high',
        '@mock-only',
        '@places-order',
        '@sign-in',
        '@unverified',
      ],
    },
    async ({ page, newAccount }) => {
      const email = uniqueEmail('payment-retry')
      const { itemName, total } = await declineThenPayWithOtherMethod(
        page,
        email
      )
      const orderNumber = await expectOrderConfirmation(page, {
        email,
        itemName,
        total,
        paymentMethod: OTHER_PAYMENT_METHOD,
      })

      // A guest's orders list only after sign-in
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
