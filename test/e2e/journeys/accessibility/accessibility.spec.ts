/**
 * Accessibility: axe's WCAG 2.2 A and AA rules, and the contrast axe does not
 * measure, on the key pages (the not-found page among them) and the account
 * and order pages, with the main menu, the search and the add-to-cart sheet
 * open, and with form errors and a refused promo code shown. Any violation
 * fails.
 */

import { expectNoAccessibilityViolations } from '../support/a11y'
import {
  addProductToCart,
  placeOrderThroughBff,
  placeReducedShippingOrderThroughBff,
  prepareCheckout,
  saveAddress,
} from '../support/checkout'
import {
  expect,
  freshAccountTest,
  signedInTest,
  test,
} from '../support/fixtures'
import { t } from '../support/i18n'
import {
  accountPages,
  addToCartDialog,
  applyPromoCode,
  authPages,
  cartPage,
  changeEmailForm,
  checkoutPages,
  expectDefaultAddress,
  expectEmailFormatError,
  expectOrderList,
  findProductUrl,
  notFoundPage,
  openMainMenu,
  openRoute,
  openSearch,
  orderDetailPage,
  orderHistoryPage,
  productList,
  productPage,
  promoCodeSection,
  searchPopup,
  typeInSearch,
} from '../support/pages'
import {
  INVALID_DISCOUNT_CODE,
  INVALID_EMAIL,
  ROUTES,
  TEST_DATA,
} from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']
/** A test that signs in. */
const ACCOUNT_TAGS = [...TAGS, '@sign-in']
/** A test that signs in and places an order through the BFF, paid on the mock psp. */
const ORDER_TAGS = [...ACCOUNT_TAGS, '@mock-psp', '@places-order']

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
    'the cart with a refused promo code breaks no rule',
    { tag: TAGS },
    async ({ page }) => {
      await addProductToCart(page)
      await openRoute(page, ROUTES.cart)
      await applyPromoCode(page, INVALID_DISCOUNT_CODE)
      await expect(promoCodeSection.error(page)).toHaveText(
        t('cart.promoCode.errors.invalid')
      )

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
    'the review step of checkout breaks no rule',
    { tag: TAGS },
    async ({ page }) => {
      await prepareCheckout(page)
      await openRoute(page, ROUTES.checkoutStep('review'))
      await expect(checkoutPages.acceptTerms(page)).toBeVisible()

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

  freshAccountTest(
    'the account overview with an order breaks no rule',
    { tag: ORDER_TAGS },
    async ({ page }) => {
      const orderNumber = await placeOrderThroughBff(page)
      await openRoute(page, ROUTES.account)
      await expect(accountPages.latestOrder(page, orderNumber)).toBeVisible()

      await expectNoAccessibilityViolations(page)
    }
  )

  signedInTest(
    'my data with errors in the e-mail form breaks no rule',
    { tag: ACCOUNT_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.accountMyData)
      const email = changeEmailForm.field(page, 'newEmail')
      await email.fill(INVALID_EMAIL)
      await changeEmailForm.submit(page).click()
      await expectEmailFormatError(email)

      await expectNoAccessibilityViolations(page)
    }
  )

  freshAccountTest(
    'the address book with a default address breaks no rule',
    { tag: ACCOUNT_TAGS },
    async ({ page, freshAccount }) => {
      await saveAddress(page, freshAccount.email, { asDefault: true })
      await openRoute(page, ROUTES.accountAddresses)
      await expectDefaultAddress(page, TEST_DATA.address)

      await expectNoAccessibilityViolations(page)
    }
  )

  freshAccountTest(
    'the order history breaks no rule',
    { tag: ORDER_TAGS },
    async ({ page }) => {
      const orderNumber = await placeOrderThroughBff(page)
      await openRoute(page, ROUTES.accountOrders)
      await expectOrderList(page, [orderNumber])

      await expectNoAccessibilityViolations(page)
    }
  )

  freshAccountTest(
    'the detail of an order with reduced shipping breaks no rule',
    { tag: ORDER_TAGS },
    async ({ page }) => {
      const orderNumber = await placeReducedShippingOrderThroughBff(page)
      await openRoute(page, ROUTES.accountOrders)
      await orderHistoryPage.viewOrder(page, orderNumber).click()
      await expect(orderDetailPage.status(page, 'Open')).toBeVisible()
      await expect(orderDetailPage.earlierPrice(page)).toBeVisible()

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
