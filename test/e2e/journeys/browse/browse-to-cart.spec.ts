/**
 * Browse to cart: from the home page through the main navigation to a category,
 * narrowed by a filter and sorted, into a product's variant and the cart. Also
 * what the product page shows of a discount, and a product two categories list.
 */

import { SEARCH_PARAM_SORT, SORT_OPTIONS } from '@config/constants'
import { expect, test } from '../support/fixtures'
import {
  addToBasket,
  addToCartDialog,
  applyFilter,
  atPath,
  cartLines,
  cartPage,
  categoryPage,
  chooseSort,
  expectFilteredList,
  expectProductPage,
  expectReducedBelowEarlier,
  expectSortedByPrice,
  findProductUrl,
  layout,
  openFromNavigation,
  openRoute,
  pickOtherVariant,
  productList,
  productPage,
  readOnlyCartLine,
  readProductHref,
  readTotal,
  summaryTotal,
  withSearchParam,
} from '../support/pages'
import { LOYALTY_PROMISE, ROUTES, TEST_DATA } from '../support/test-data'

test.describe('Browse to cart', { tag: '@browse' }, () => {
  test(
    'browses from the menu to a filtered, sorted category and adds a variant to the cart',
    { tag: ['@desktop', '@mobile', '@priority-critical', '@unverified'] },
    async ({ page, isMobile }) => {
      const { navigationItem, filter, productName } = TEST_DATA.browse
      const sort = SORT_OPTIONS.PRICE_ASC

      await openRoute(page, ROUTES.home)
      await openFromNavigation(page, navigationItem, isMobile)
      await expect(page).toHaveURL(atPath(ROUTES.browseCategory))
      await expect(productList.tiles(page)).not.toHaveCount(0)

      const applied = await applyFilter(page, filter)
      await expect(
        categoryPage.activeFilter(page, filter.facet, filter.option)
      ).toBeVisible()
      await expectFilteredList(page, applied)

      await chooseSort(page, sort)
      await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_SORT, sort))
      await expectSortedByPrice(page, sort)
      await expect(
        categoryPage.activeFilter(page, filter.facet, filter.option)
      ).toBeVisible()
      await expectFilteredList(page, applied)

      const href = await readProductHref(productList.tile(page, productName))
      await productList.tile(page, productName).click()
      await expectProductPage(page, href)

      const variantId = await pickOtherVariant(page)
      await addToBasket(page, variantId)

      const miniCart = addToCartDialog.dialog(page, 1)
      await expect(miniCart).toBeVisible()
      await expect(cartLines.all(miniCart)).toHaveCount(1)
      const line = TEST_DATA.cartLineShowsProductName
        ? productName
        : await readOnlyCartLine(miniCart)
      await expect(cartLines.product(miniCart, line)).toBeVisible()
      await expect(cartLines.quantity(miniCart, line, 1)).toBeVisible()
      const total = await readTotal(miniCart)

      await addToCartDialog.goToCart(page).click()
      await expect(cartPage.heading(page, 1)).toBeVisible()
      const cart = layout.main(page)
      await expect(cartLines.all(cart)).toHaveCount(1)
      await expect(cartLines.product(cart, line)).toBeVisible()
      await expect(cartLines.quantity(cart, line, 1)).toBeVisible()
      await expect(summaryTotal(cart, total)).toBeVisible()
    }
  )

  test(
    'a discounted product shows its badge, reduced price, earlier price and 30-day lowest price',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.discountedProduct)
      await expect(productPage.addToBasket(page)).toBeVisible()

      await expect(productPage.discountBadge(page)).toBeVisible()
      await expect(productPage.lowestPriceOf30Days(page)).toBeVisible()
      await expectReducedBelowEarlier(page)
    }
  )

  test(
    'a product without a discount shows no discount',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      test.skip(
        !ROUTES.regularProduct,
        'the test data names no product without a discount'
      )

      await openRoute(page, ROUTES.regularProduct!)
      await expect(productPage.addToBasket(page)).toBeVisible()

      await expect(productPage.discountBadge(page)).toHaveCount(0)
      await expect(productPage.earlierPrice(page)).toHaveCount(0)
      await expect(productPage.reducedPrice(page)).toHaveCount(0)
      await expect(productPage.lowestPriceOf30Days(page)).toHaveCount(0)
    }
  )

  test(
    'a product page promises no loyalty bonus',
    { tag: ['@desktop', '@mobile', '@priority-low', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, await findProductUrl(page))
      await expect(productPage.addToBasket(page)).toBeVisible()

      await expect(productPage.buyBox(page)).not.toContainText(LOYALTY_PROMISE)
    }
  )

  test(
    'a product two categories list opens the same product page from both',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      test.skip(
        !TEST_DATA.productInTwoCategories,
        'the test data names no product assigned to two categories'
      )
      const { name } = TEST_DATA.productInTwoCategories!
      const [first, second] = ROUTES.categoriesOfSharedProduct!

      await openRoute(page, first)
      const href = await readProductHref(productList.tile(page, name))

      await openRoute(page, second)
      await expect(productList.tile(page, name)).toHaveAttribute('href', href)
      await productList.tile(page, name).click()
      await expectProductPage(page, href)
      await expect(productPage.heading(page, name)).toBeVisible()
    }
  )
})
