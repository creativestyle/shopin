/**
 * The JavaScript a shopper's browser downloads on the first load of each
 * measured page stays within the route budget (performance/budgets.ts). Shop
 * build only: playwright.config.ts leaves it out on the demo config.
 */

import { addProductToCart, prepareCheckout } from '../journeys/support/checkout'
import { test } from '../journeys/support/fixtures'
import {
  expectFirstLoadJsWithinBudget,
  findProductUrl,
} from '../journeys/support/pages'
import { ROUTES } from '../journeys/support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']

test.describe('First-load JS budget', { tag: '@smoke' }, () => {
  test('home', { tag: TAGS }, async ({ page }) => {
    await expectFirstLoadJsWithinBudget(page, ROUTES.home)
  })

  test('category page', { tag: TAGS }, async ({ page }) => {
    await expectFirstLoadJsWithinBudget(page, ROUTES.category)
  })

  test('product page', { tag: TAGS }, async ({ page }) => {
    const productUrl = await findProductUrl(page)

    await expectFirstLoadJsWithinBudget(page, productUrl)
  })

  test('cart with a line', { tag: TAGS }, async ({ page }) => {
    await addProductToCart(page)

    await expectFirstLoadJsWithinBudget(page, ROUTES.cart)
  })

  test('checkout review step', { tag: TAGS }, async ({ page }) => {
    await prepareCheckout(page)

    await expectFirstLoadJsWithinBudget(page, ROUTES.checkoutStep('review'))
  })
})
