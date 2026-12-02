/**
 * Guest checkout: a one-line cart walked through every checkout step, paid on
 * the test payment page, ending on the order confirmation with an empty cart.
 */

import { addProductToCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  addToCartDialog,
  atPath,
  cartPage,
  checkoutPages,
  fillAddressForm,
  layout,
  openRoute,
  orderCompletePage,
  payOnMockedPaymentPage,
  readOrderNumber,
  readSummaryTotal,
  summaryTotal,
} from '../support/pages'
import {
  PAYMENT_METHOD,
  ROUTES,
  TEST_DATA,
  uniqueEmail,
} from '../support/test-data'

test.describe('Guest checkout', { tag: '@checkout' }, () => {
  test(
    'guest checks out a one-line cart and sees the order confirmation',
    {
      tag: ['@desktop', '@mobile', '@priority-critical', '@unverified'],
    },
    async ({ page }) => {
      const email = uniqueEmail('guest-checkout')

      await addProductToCart(page)
      await expect(addToCartDialog.dialog(page, 1)).toBeVisible()
      await addToCartDialog.goToCart(page).click()
      await expect(cartPage.heading(page, 1)).toBeVisible()

      await cartPage.checkout(page).click()
      await checkoutPages.orderAsGuest(page).click()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('billing')))

      await fillAddressForm(checkoutPages.activeStep(page, 'billing'), email)
      await checkoutPages.continueTo(page, 'billing', 'shipping').click()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('shipping')))

      await expect(checkoutPages.sameAsBilling(page)).toBeChecked()
      await checkoutPages.continueTo(page, 'shipping', 'deliveryMethod').click()
      await expect(page).toHaveURL(
        atPath(ROUTES.checkoutStep('deliveryMethod'))
      )

      const { deliveryMethod } = TEST_DATA
      await checkoutPages.deliveryMethod(page, deliveryMethod.option).click()
      await expect(
        checkoutPages.deliveryMethod(page, deliveryMethod.option)
      ).toBeChecked()
      await checkoutPages.continueTo(page, 'deliveryMethod', 'payment').click()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('payment')))

      await checkoutPages.paymentMethod(page, PAYMENT_METHOD).click()
      await expect(
        checkoutPages.paymentMethod(page, PAYMENT_METHOD)
      ).toBeChecked()
      await checkoutPages.continueTo(page, 'payment', 'review').click()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))

      await expect(checkoutPages.orderSummaryItems(page)).toHaveCount(1)
      const itemName = await checkoutPages.orderSummaryItems(page).innerText()
      const total = await readSummaryTotal(page)

      await checkoutPages.acceptTerms(page).click()
      await checkoutPages.buyNow(page).click()
      await payOnMockedPaymentPage(page)

      await expect(orderCompletePage.heading(page)).toBeVisible()
      const orderNumber = await readOrderNumber(page)
      await expect(
        orderCompletePage.confirmation(page, { orderNumber, email })
      ).toBeVisible()
      await expect(orderCompletePage.items(page)).toHaveCount(1)
      await expect(orderCompletePage.item(page, itemName)).toBeVisible()
      await expect(
        summaryTotal(orderCompletePage.summary(page), total)
      ).toBeVisible()
      await expect(
        orderCompletePage.detail(page, deliveryMethod.name)
      ).toBeVisible()
      await expect(orderCompletePage.detail(page, PAYMENT_METHOD)).toBeVisible()
      const { streetName, streetNumber, postalCode, city } = TEST_DATA.address
      await expect(
        orderCompletePage.detail(page, `${streetName} ${streetNumber}`)
      ).toBeVisible()
      await expect(
        orderCompletePage.detail(page, `${postalCode} ${city}`)
      ).toBeVisible()

      await openRoute(page, ROUTES.cart)
      await expect(cartPage.heading(page, 0)).toBeVisible()
      await expect(cartPage.emptyMessage(page)).toBeVisible()
    }
  )
})
