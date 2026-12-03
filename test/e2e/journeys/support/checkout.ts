/**
 * Checkout preparation: a product put in the cart from its page (also in
 * another session's browser) and, for tests that start inside checkout, every
 * earlier step filled through the BFF.
 */

import { expect, type BrowserContext, type Page } from '@playwright/test'
import { bffApi } from './bff-api'
import {
  findProductUrl,
  openRoute,
  productPage,
  readCartLineNames,
} from './pages'
import { TEST_DATA, uniqueEmail } from './test-data'

/** Adds a product from its product page: the one at `href`, or one of the test-data category. */
export async function addProductToCart(page: Page, href?: string) {
  await openRoute(page, href ?? (await findProductUrl(page)))
  const added = page.waitForResponse(
    (res) =>
      res.url().includes('/cart/items') && res.request().method() === 'POST'
  )
  await productPage.addToBasket(page).click()
  expect((await added).ok(), 'add to cart').toBe(true)
}

/** Adds the product at `href` in another session's browser and returns its cart line's name. */
export async function addCartLineIn(
  context: BrowserContext,
  href: string
): Promise<string> {
  const page = await context.newPage()
  await addProductToCart(page, href)
  const [name] = await readCartLineNames(page, 1)
  await page.close()
  return name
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
