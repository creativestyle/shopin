/**
 * Accessibility: axe's WCAG 2.2 A and AA rules on the key pages, the not-found
 * page and a refused social sign-in among them, and with the main menu, the
 * search and the add-to-cart sheet open. Any violation fails.
 */

import { expectNoAccessibilityViolations } from '../support/a11y'
import { addProductToCart, prepareCheckout } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  addToCartDialog,
  authPages,
  cancelAtTestProvider,
  cartPage,
  checkoutPages,
  findProductUrl,
  notFoundPage,
  openMainMenu,
  openRoute,
  openSearch,
  productList,
  productPage,
  searchPopup,
  socialSignIn,
  typeInSearch,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']

test.describe('Accessibility', { tag: '@accessibility' }, () => {
  test('the home page breaks no rule', { tag: TAGS }, async ({ page }) => {
    await openRoute(page, ROUTES.home)

    await expectNoAccessibilityViolations(page)
  })

  test('a category page breaks no rule', { tag: TAGS }, async ({ page }) => {
    await openRoute(page, ROUTES.category)
    await expect(productList.tiles(page)).not.toHaveCount(0)

    await expectNoAccessibilityViolations(page)
  })

  test('the not-found page breaks no rule', { tag: TAGS }, async ({ page }) => {
    // Where every sign-in and account URL of a shop without sign-in leads
    await page.goto(ROUTES.unknownProduct)
    await expect(notFoundPage.heading(page)).toBeVisible()

    await expectNoAccessibilityViolations(page)
  })

  test('a product page breaks no rule', { tag: TAGS }, async ({ page }) => {
    await openRoute(page, await findProductUrl(page))
    await expect(productPage.addToBasket(page)).toBeVisible()

    await expectNoAccessibilityViolations(page)
  })

  test(
    'the cart with a line breaks no rule',
    { tag: TAGS },
    async ({ page }) => {
      await addProductToCart(page)
      await openRoute(page, ROUTES.cart)
      await expect(cartPage.lines(page)).toHaveCount(1)

      await expectNoAccessibilityViolations(page)
    }
  )

  test(
    'the billing step of checkout breaks no rule',
    { tag: TAGS },
    async ({ page }) => {
      await prepareCheckout(page)
      await openRoute(page, ROUTES.checkoutStep('billing'))
      await expect(checkoutPages.activeStep(page, 'billing')).toBeVisible()

      await expectNoAccessibilityViolations(page)
    }
  )

  test(
    'the sign-in page breaks no rule',
    { tag: [...TAGS, '@sign-in'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.signIn)
      await expect(authPages.signInButton(page)).toBeVisible()

      await expectNoAccessibilityViolations(page)
    }
  )

  test(
    'a social sign-in the shopper cancelled at the provider breaks no rule',
    { tag: [...TAGS, '@sign-in', '@mock-only'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.signIn)
      await cancelAtTestProvider(page)
      await expect(socialSignIn.failed(page)).toBeVisible()

      await expectNoAccessibilityViolations(page)
    }
  )

  test(
    'the open main menu breaks no rule',
    { tag: TAGS },
    async ({ page, isMobile }) => {
      await openRoute(page, ROUTES.home)
      await openMainMenu(page, isMobile)

      await expectNoAccessibilityViolations(page)
    }
  )

  test(
    'the open search with suggestions breaks no rule',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      await openSearch(page)
      await typeInSearch(page, TEST_DATA.searchTerm)
      await expect(searchPopup.products(page)).not.toHaveCount(0)

      await expectNoAccessibilityViolations(page)
    }
  )

  test(
    'the open add-to-cart sheet breaks no rule',
    { tag: TAGS },
    async ({ page }) => {
      await addProductToCart(page)
      await expect(addToCartDialog.dialog(page, 1)).toBeVisible()

      await expectNoAccessibilityViolations(page)
    }
  )
})
