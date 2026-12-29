/**
 * The JavaScript a shopper's browser downloads on the first load of each
 * measured page stays within its budget (performance/budgets.ts). The budgets
 * are this checkout's shop build's: skipped on the demo config, against an
 * external stack and outside Chromium.
 */

import { USES_EXTERNAL_STACK } from '../config'
import { resolveIntegrations } from '../stack/integration-choice'
import { addProductToCart, prepareCheckout } from '../journeys/support/checkout'
import { test } from '../journeys/support/fixtures'
import {
  expectFirstLoadJsWithinBudget,
  findProductUrl,
} from '../journeys/support/pages'
import { ROUTES } from '../journeys/support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']

test.describe('First-load JS budget', { tag: '@smoke' }, () => {
  test.skip(
    resolveIntegrations().demo || USES_EXTERNAL_STACK,
    'the budgets are for the shop build of this checkout'
  )
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'measured through Chromium’s DevTools protocol; every browser is served the same scripts'
  )

  test('home', { tag: TAGS }, async ({ page }) => {
    await expectFirstLoadJsWithinBudget(page, 'home', ROUTES.home)
  })

  test('category page', { tag: TAGS }, async ({ page }) => {
    await expectFirstLoadJsWithinBudget(page, 'category', ROUTES.category)
  })

  test('product page', { tag: TAGS }, async ({ page }) => {
    const productUrl = await findProductUrl(page)

    await expectFirstLoadJsWithinBudget(page, 'product', productUrl)
  })

  test('cart with a line', { tag: TAGS }, async ({ page }) => {
    await addProductToCart(page)

    await expectFirstLoadJsWithinBudget(page, 'cart', ROUTES.cart)
  })

  test('checkout review step', { tag: TAGS }, async ({ page }) => {
    await prepareCheckout(page)

    await expectFirstLoadJsWithinBudget(
      page,
      'checkoutReview',
      ROUTES.checkoutStep('review')
    )
  })
})
