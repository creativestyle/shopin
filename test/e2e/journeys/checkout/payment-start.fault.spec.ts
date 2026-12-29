/**
 * A payment start the BFF fails or answers late, forced through the fault
 * proxy: the shopper stays on review with a translated message or the pending
 * state, a second press starts no second payment, and one order results.
 */

import { ordersAfterSignIn, prepareCheckout } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  atPath,
  checkoutPages,
  demoPaymentPage,
  errorToast,
  expectNoTechnicalDetail,
  openRoute,
  orderCompletePage,
  payOnDemoPaymentPage,
  placeOrder,
  sendsNoBffRequest,
} from '../support/pages'
import { BFF_ROUTES, ROUTES } from '../support/test-data'

// Longer than the checks made meanwhile, sendsNoBffRequest()'s window included
const START_HANGS_MS = 5000

const TAGS = ['@desktop', '@priority-critical', '@unverified']

test.describe(
  'Payment start the BFF fails',
  { tag: ['@checkout', '@mock-psp'] },
  () => {
    test(
      'a payment start that fails says so and keeps the shopper on review, and opens the payment page once the BFF answers and they press again',
      { tag: TAGS },
      async ({ page, faults }) => {
        await prepareCheckout(page)
        await openRoute(page, ROUTES.checkoutStep('review'))
        await faults.fail(BFF_ROUTES.paymentStart, { method: 'POST' })

        await placeOrder(page)

        await expect(errorToast.startPayment(page)).toBeVisible()
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))
        await expect(checkoutPages.buyNow(page)).toBeEnabled()
        await expectNoTechnicalDetail(page, 500)

        await faults.reset()
        await checkoutPages.buyNow(page).click()
        await expect(demoPaymentPage.heading(page)).toBeVisible()
      }
    )

    test(
      'a payment start that hangs shows it is in progress, a second press sends nothing, and one order is placed once it answers',
      { tag: [...TAGS, '@places-order', '@sign-in'] },
      async ({ page, faults, newAccount }) => {
        await prepareCheckout(page)
        await openRoute(page, ROUTES.checkoutStep('review'))
        // Not hang(): Chrome itself sends a request again when its held connection closes
        await faults.delay(BFF_ROUTES.paymentStart, START_HANGS_MS, {
          method: 'POST',
        })

        await placeOrder(page)

        const pending = checkoutPages.buyNowPending(page)
        await expect(pending).toHaveAttribute('aria-busy', 'true')
        await expect(pending).toHaveAttribute('aria-disabled', 'true')
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))
        await expectNoTechnicalDetail(page)
        // By keyboard: Playwright does not click an aria-disabled button
        await expect(pending).toBeFocused()
        await sendsNoBffRequest(page, 'POST', '/payment/initiate', () =>
          page.keyboard.press('Enter')
        )
        await expect(pending).toBeVisible()

        await payOnDemoPaymentPage(page)
        await expect(orderCompletePage.heading(page)).toBeVisible()
        expect(await faults.totalHits(), 'payment starts').toBe(1)
        // A guest's orders list only after sign-in
        const { total } = await ordersAfterSignIn(page, newAccount)
        expect(total, 'orders placed').toBe(1)
      }
    )
  }
)
