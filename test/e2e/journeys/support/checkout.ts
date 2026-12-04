/**
 * Checkout preparation and walks: a product put in the cart from its page, a
 * guest walked to the review step and, for tests that start inside checkout,
 * every earlier step filled through the BFF.
 */

import { expect, type Page } from '@playwright/test'
import { bffApi, listOrders, signInThroughBff } from './bff-api'
import type { Account } from './fixtures'
import {
  addToCartDialog,
  atPath,
  cartPage,
  checkoutPages,
  demoPaymentPage,
  fillAddressForm,
  findProductUrl,
  openRoute,
  productPage,
} from './pages'
import { ROUTES, TEST_DATA, uniqueEmail } from './test-data'

/** Adds a product of the test-data category from its product page. */
export async function addProductToCart(page: Page) {
  await openRoute(page, await findProductUrl(page))
  const added = page.waitForResponse(
    (res) =>
      res.url().includes('/cart/items') && res.request().method() === 'POST'
  )
  await productPage.addToBasket(page).click()
  expect((await added).ok(), 'add to cart').toBe(true)
}

/** Walks a guest from an empty cart to the review step with the test data and `paymentMethod`. */
export async function walkGuestCheckoutToReview(
  page: Page,
  { email, paymentMethod }: { email: string; paymentMethod: string }
) {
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
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('deliveryMethod')))

  const { deliveryMethod } = TEST_DATA
  await checkoutPages.deliveryMethod(page, deliveryMethod.option).click()
  await expect(
    checkoutPages.deliveryMethod(page, deliveryMethod.option)
  ).toBeChecked()
  await checkoutPages.continueTo(page, 'deliveryMethod', 'payment').click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('payment')))

  await choosePaymentMethodAndReview(page, paymentMethod)
}

/** On the payment step: picks `paymentMethod` and continues to the review step. */
export async function choosePaymentMethodAndReview(
  page: Page,
  paymentMethod: string
) {
  await checkoutPages.paymentMethod(page, paymentMethod).click()
  await expect(checkoutPages.paymentMethod(page, paymentMethod)).toBeChecked()
  await checkoutPages.continueTo(page, 'payment', 'review').click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))
}

/** Signs the page's guest session in as `account` and lists its orders, the guest's included. */
export async function ordersAfterSignIn(page: Page, account: Account) {
  const api = bffApi(page.context().request)
  await signInThroughBff(api, account)
  return listOrders(api)
}

/** A cart with a product and every checkout step completed, ready for review. */
export async function prepareCheckout(page: Page) {
  await addProductToCart(page)
  const api = bffApi(page.context().request)
  const { countryCode, ...address } = TEST_DATA.address
  const fullAddress = {
    ...address,
    country: countryCode,
    email: uniqueEmail('checkout'),
  }
  await api.put('cart/billing-address', fullAddress)
  await api.put('cart/shipping-address', fullAddress)

  const { shippingMethods } = await api.get<{
    shippingMethods: { id: string; isDefault?: boolean }[]
  }>('cart/shipping-methods')
  const shipping =
    shippingMethods.find((method) => method.isDefault) ?? shippingMethods[0]
  await api.put('cart/shipping-method', { shippingMethodId: shipping.id })

  const { paymentMethods } = await api.get<{
    paymentMethods: {
      id: string
      name: string
      provider: string
      isDefault?: boolean
    }[]
  }>('payment/methods')
  const payment =
    paymentMethods.find((method) => method.isDefault) ?? paymentMethods[0]
  await api.put('payment/method', {
    paymentMethodId: payment.id,
    provider: payment.provider,
    paymentMethodName: payment.name,
  })
}

/** A prepared checkout placed from the review step: the shopper is on the payment integration's page. */
export async function placeOrderToPaymentPage(page: Page) {
  await prepareCheckout(page)
  await openRoute(page, ROUTES.checkoutStep('review'))
  await checkoutPages.acceptTerms(page).check()
  await checkoutPages.buyNow(page).click()
  await expect(demoPaymentPage.heading(page)).toBeVisible()
}
