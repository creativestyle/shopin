/**
 * Registered checkout: a signed-in customer with a saved default address skips
 * the account step, keeps the preselected address and finds the new order first
 * in the order history, with its lines, address and total.
 */

import {
  addProductToCart,
  openCheckoutFromCart,
  placeOrderThroughBff,
  saveAddress,
  shipToBillingAddressAndReview,
} from '../support/checkout'
import { expect, freshAccountTest as test } from '../support/fixtures'
import {
  atPath,
  checkoutPages,
  expectOneLineOrderDetail,
  expectOrderConfirmation,
  expectOrderList,
  openRoute,
  orderHistoryPage,
  payOnDemoPaymentPage,
  placeOrder,
  readOneLineSummary,
} from '../support/pages'
import { PAYMENT_METHOD, ROUTES } from '../support/test-data'

test.describe(
  'Registered checkout',
  { tag: ['@checkout', '@sign-in', '@mock-psp'] },
  () => {
    test(
      'signed-in customer checks out with the saved address and finds the order first in the order history',
      {
        tag: [
          '@desktop',
          '@mobile',
          '@priority-critical',
          '@places-order',
          '@unverified',
        ],
      },
      async ({ page, freshAccount }) => {
        await saveAddress(page, freshAccount.email, { asDefault: true })
        const earlierOrderNumber = await placeOrderThroughBff(page)

        await addProductToCart(page)
        await openCheckoutFromCart(page)
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('billing')))

        await expect(checkoutPages.savedAddress(page, 'billing')).toBeChecked()
        await checkoutPages.continueTo(page, 'billing', 'shipping').click()
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('shipping')))
        await shipToBillingAddressAndReview(page, PAYMENT_METHOD)

        const { itemName, total } = await readOneLineSummary(page)
        await placeOrder(page)
        await payOnDemoPaymentPage(page)
        const orderNumber = await expectOrderConfirmation(page, {
          email: freshAccount.email,
          itemName,
          total,
          paymentMethod: PAYMENT_METHOD,
        })

        await openRoute(page, ROUTES.accountOrders)
        await expectOrderList(page, [orderNumber, earlierOrderNumber])

        await orderHistoryPage.viewOrder(page, orderNumber).click()
        await expectOneLineOrderDetail(page, { orderNumber, itemName, total })
      }
    )
  }
)
