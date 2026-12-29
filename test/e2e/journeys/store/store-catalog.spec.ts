/**
 * Store-specific catalog and prices: a store's Product Selection decides what
 * it lists, finds and sells; its published Product Tailoring what a product
 * looks like there; its distribution channel what the product costs. The test
 * data names which store does what, so the tests visit both stores whatever
 * the run's language.
 */

import { addToCartStatus, bffApi, readProductId } from '../support/bff-api'
import { expect, test } from '../support/fixtures'
import { linkPath, LOCALE, localePath, OTHER_LOCALE } from '../support/i18n'
import {
  addToBasket,
  atPath,
  cartPage,
  expectPrice,
  layout,
  notFoundPage,
  openRoute,
  openSearch,
  pageTitle,
  productCards,
  productList,
  productPage,
  searchPage,
  searchPopup,
  switchLanguage,
  typeInSearch,
} from '../support/pages'
import {
  LOCALE_TEST_DATA,
  OTHER_TEST_DATA,
  ROUTES,
  STORE_CATALOG,
  TEST_DATA,
} from '../support/test-data'

test.describe('Store-specific catalog and prices', { tag: '@store' }, () => {
  test(
    'a store with a Product Selection lists, finds and sells only its selection, and a store without one the product it leaves out',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page, context, isMobile }) => {
      test.skip(
        !STORE_CATALOG.assortment,
        'the test data names no store with a Product Selection and one without'
      )
      const { store, other } = STORE_CATALOG.assortment!
      const sold = LOCALE_TEST_DATA[other].storeAssortmentProduct!
      const left = LOCALE_TEST_DATA[store].storeAssortmentProduct!

      await openRoute(page, linkPath(sold.path, other))
      await expect(productPage.heading(page, sold.name, other)).toBeVisible()
      const productId = await readProductId(
        bffApi(context.request, undefined, other),
        sold.path
      )

      await openRoute(page, ROUTES.search(sold.searchTerm, other))
      await expect(
        searchPage.resultHeading(page, sold.searchTerm, undefined, other)
      ).toBeVisible()
      await expect(productList.tile(page, sold.name, other)).toBeVisible()

      await openRoute(page, linkPath(sold.categoryPath, other))
      await openSearch(page, other)
      await typeInSearch(page, sold.searchTerm, other)
      await expect(searchPopup.product(page, sold.name, other)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(productList.tile(page, sold.name, other)).toBeVisible()

      await switchLanguage(
        page,
        { from: other, to: store, path: localePath(left.categoryPath, store) },
        isMobile
      )
      await expect(productList.tiles(page, store)).not.toHaveCount(0)
      await expect(productList.tile(page, left.name, store)).toHaveCount(0)

      await openSearch(page, store)
      await typeInSearch(page, left.searchTerm, store)
      await expect(searchPopup.products(page, store)).not.toHaveCount(0)
      await expect(searchPopup.product(page, left.name, store)).toHaveCount(0)

      await openRoute(page, ROUTES.search(left.searchTerm, store))
      await expect(
        searchPage.resultHeading(page, left.searchTerm, undefined, store)
      ).toBeVisible()
      await expect(productList.tiles(page, store)).not.toHaveCount(0)
      await expect(productList.tile(page, left.name, store)).toHaveCount(0)

      const response = await page.goto(linkPath(left.path, store))
      expect(response?.status(), 'status of the product page').toBe(404)
      await expect(notFoundPage.heading(page, store)).toBeVisible()
      await expect(productPage.addToBasket(page, store)).toHaveCount(0)
      expect(
        await addToCartStatus(
          bffApi(context.request, undefined, store),
          productId
        ),
        'status of adding the product to the cart'
      ).toBe(400)
    }
  )

  test(
    "a store's tailoring shows on the product card and page, and another store shows the product's own data",
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page, isMobile }) => {
      test.skip(
        !STORE_CATALOG.tailoring,
        'the test data names no store with a published tailoring and one without'
      )
      const { store, other } = STORE_CATALOG.tailoring!
      const tailored = LOCALE_TEST_DATA[store].storeTailoredProduct!
      const { metaTitle, imageAlt } = tailored.tailoring!
      const own = LOCALE_TEST_DATA[other].storeTailoredProduct!

      await openRoute(page, linkPath(tailored.categoryPath, store))
      await expect(
        productCards.image(layout.main(page), tailored.name, imageAlt)
      ).toBeVisible()
      await productList.tile(page, tailored.name, store).click()

      await expect(
        productPage.heading(page, tailored.name, store)
      ).toBeVisible()
      await expect(productPage.details(page, store)).toHaveText(
        tailored.description
      )
      await expect(productPage.image(page, imageAlt)).toBeVisible()
      await expect(page).toHaveTitle(pageTitle(metaTitle))

      await switchLanguage(
        page,
        { from: store, to: other, path: localePath(own.path, other) },
        isMobile
      )
      await expect(productPage.heading(page, own.name, other)).toBeVisible()
      await expect(productPage.details(page, other)).toHaveText(own.description)
      await expect(productPage.image(page, imageAlt)).toHaveCount(0)
      await expect(page).not.toHaveTitle(pageTitle(metaTitle))
    }
  )

  test(
    "the product page and the cart line show the store's price, and the other store's after a switch",
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page, isMobile }) => {
      test.skip(
        !TEST_DATA.storePricedProduct || !OTHER_TEST_DATA.storePricedProduct,
        'the test data names no product priced per store'
      )
      const here = TEST_DATA.storePricedProduct!
      const there = OTHER_TEST_DATA.storePricedProduct!

      await openRoute(page, linkPath(here.categoryPath))
      await productList.tile(page, here.name).click()
      await expect(page).toHaveURL(atPath(localePath(here.path)))
      const productUrl = page.url()
      await expectPrice(productPage.prices(page), here.priceInCents, LOCALE)
      await addToBasket(page)
      await openRoute(page, ROUTES.cart)
      await expect(cartPage.heading(page, 1)).toBeVisible()
      await expect(cartPage.unitPrice(page, here.priceInCents)).toBeVisible()

      await openRoute(page, productUrl)
      await switchLanguage(
        page,
        {
          from: LOCALE,
          to: OTHER_LOCALE,
          path: localePath(there.path, OTHER_LOCALE),
        },
        isMobile
      )
      await expectPrice(
        productPage.prices(page, OTHER_LOCALE),
        there.priceInCents,
        OTHER_LOCALE
      )
      await addToBasket(page, undefined, OTHER_LOCALE)
      await openRoute(page, ROUTES.otherLocale.cart)
      await expect(cartPage.heading(page, 1, OTHER_LOCALE)).toBeVisible()
      await expect(
        cartPage.unitPrice(page, there.priceInCents, OTHER_LOCALE)
      ).toBeVisible()
    }
  )
})
