/**
 * Payment return reloaded while the first request for the payment's result is
 * still unanswered: the shopper reads that the order is being processed, before
 * and after the reload, and ends on the confirmation of the one order.
 */

import { bffApi } from '../support/bff-api'
import {
  ordersAfterSignIn,
  prepareCheckout,
  startPaymentThroughBff,
} from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  atPath,
  checkoutPages,
  openRoute,
  orderCompletePage,
} from '../support/pages'
import { BFF_ROUTES, ROUTES } from '../support/test-data'

test.describe(
  'Payment return reload',
  { tag: ['@checkout', '@mock-psp'] },
  () => {
    test(
      'guest reloads the payment return during processing and gets one order',
      {
        tag: [
          '@desktop',
          '@priority-high',
          '@mock-only',
          '@places-order',
          '@sign-in',
          '@unverified',
        ],
      },
      async ({ page, faults, newAccount }) => {
        await prepareCheckout(page)
        const paymentId = await startPaymentThroughBff(page)
        // The BFF has ordered the cart, but the browser never gets that answer
        await bffApi(page.context().request).post('payment/return', {
          paymentId,
          params: { result: 'paid' },
        })
        await faults.hang(BFF_ROUTES.paymentReturn, { method: 'POST' })
        // The mock provider's pay link returns with result=paid
        await openRoute(page, `${ROUTES.paymentReturn(paymentId)}&result=paid`)
        await expect.poll(() => faults.totalHits()).toBe(1)
        await expect(checkoutPages.paymentProcessing(page)).toBeVisible()

        await page.reload()
        await expect.poll(() => faults.totalHits()).toBe(2)
        await expect(checkoutPages.paymentProcessing(page)).toBeVisible()

        await faults.reset()
        await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete), {
          // The reset drops the held request: the return page asks again after 2 s
          timeout: 15_000,
        })
        await expect(orderCompletePage.heading(page)).toBeVisible()
        const { total } = await ordersAfterSignIn(page, newAccount)
        expect(total, "the guest session's order count").toBe(1)
      }
    )
  }
)
