/**
 * Language, store and currency switch: a shopper switches the language on a
 * category page and lands on the other store, with its slug, labels, currency
 * and cart, then switches back to their own cart. Also a deep link to a
 * product page in the other language. Runs from `E2E_LOCALE` to the other
 * language: English to German by default.
 */

import { addProductToCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import { LOCALE, OTHER_LOCALE } from '../support/i18n'
import {
  atPath,
  cartPage,
  categoryPage,
  expectPricesIn,
  expectStorefrontLanguage,
  layout,
  openRoute,
  productList,
  productPage,
  readCartLineNames,
  switchLanguage,
} from '../support/pages'
import { OTHER_TEST_DATA, ROUTES } from '../support/test-data'

test.describe('Language, store and currency switch', { tag: '@locale' }, () => {
  test(
    'switching the language on a category page shows the other store and its cart, and switching back the first cart',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page, isMobile }) => {
      await addProductToCart(page)
      const [line] = await readCartLineNames(page, 1)

      await openRoute(page, ROUTES.category)
      await expectStorefrontLanguage(page, LOCALE)
      await expectPricesIn(productList.prices(page), LOCALE)

      // Both integrations keep the slug in both languages, so this proves the prefix (#573)
      await switchLanguage(
        page,
        { from: LOCALE, to: OTHER_LOCALE, path: ROUTES.otherLocale.category },
        isMobile
      )
      await expect(categoryPage.sortBy(page, OTHER_LOCALE)).toBeVisible()
      await expectPricesIn(productList.prices(page), OTHER_LOCALE)

      await layout.cartLink(page, OTHER_LOCALE).click()
      await expect(page).toHaveURL(atPath(ROUTES.otherLocale.cart))
      await expect(cartPage.heading(page, 0, OTHER_LOCALE)).toBeVisible()
      await expect(cartPage.emptyMessage(page, OTHER_LOCALE)).toBeVisible()

      await switchLanguage(
        page,
        { from: OTHER_LOCALE, to: LOCALE, path: ROUTES.cart },
        isMobile
      )
      await expect(cartPage.heading(page, 1)).toBeVisible()
      await expect(cartPage.line(page, line)).toBeVisible()
      await expect(cartPage.lineQuantity(page, line)).toHaveValue('1')
      await expectPricesIn(cartPage.prices(page), LOCALE)
    }
  )

  test(
    'a deep link to a product page in the other language opens it in that language',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const { name } = OTHER_TEST_DATA.localizedProduct

      await openRoute(page, ROUTES.otherLocale.localizedProductLink)

      await expect(page).toHaveURL(atPath(ROUTES.otherLocale.localizedProduct))
      await expectStorefrontLanguage(page, OTHER_LOCALE)
      await expect(productPage.heading(page, name, OTHER_LOCALE)).toBeVisible()
      await expectPricesIn(productPage.prices(page, OTHER_LOCALE), OTHER_LOCALE)
    }
  )
})
