/**
 * Search: the header search's suggestions lead to a product, a submitted term
 * to its results, and a term without matches to an empty state with a way back.
 */

import { ITEMS_PER_PAGE } from '@config/constants'
import { expect, test } from '../support/fixtures'
import {
  atPath,
  chooseSearchProduct,
  expectHomePage,
  expectPagination,
  expectSearchProducts,
  openRoute,
  openSearch,
  pickSearchWord,
  productList,
  productPage,
  readOtherSearchWord,
  readPageHeadings,
  readProductHref,
  readSearchResultCount,
  readUniqueProductName,
  searchPage,
  searchPopup,
  submitSearch,
  typeInSearch,
} from '../support/pages'
import { ROUTES, SEARCH_PREFIX, TEST_DATA } from '../support/test-data'

test.describe('Search', { tag: '@search' }, () => {
  test(
    'picks a product suggestion and lands on its product page',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page, isMobile }) => {
      await openRoute(page, ROUTES.home)
      await openSearch(page)
      await expect(searchPopup.input(page)).toBeFocused()

      await typeInSearch(page, SEARCH_PREFIX)
      const name = await readUniqueProductName(
        searchPopup.products(page),
        SEARCH_PREFIX
      )
      const href = await readProductHref(searchPopup.product(page, name))

      await chooseSearchProduct(page, name, isMobile)
      await expect(page).toHaveURL(atPath(href))
      await expect(productPage.addToBasket(page)).toBeVisible()
    }
  )

  test(
    'submits a term, sees the result count and opens a result',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      const term = TEST_DATA.searchTerm

      await openRoute(page, ROUTES.home)
      await openSearch(page)
      await submitSearch(page, term)
      await expect(page).toHaveURL(atPath(ROUTES.search(term)))

      const count = await readSearchResultCount(page, term)
      expect(count).toBeGreaterThan(0)
      await expect(productList.tiles(page)).toHaveCount(
        Math.min(count, ITEMS_PER_PAGE)
      )
      await expectPagination(page, Math.ceil(count / ITEMS_PER_PAGE))

      const name = await readUniqueProductName(productList.tiles(page), term)
      const href = await readProductHref(productList.tile(page, name))
      await productList.tile(page, name).click()
      await expect(page).toHaveURL(atPath(href))
      await expect(productPage.addToBasket(page)).toBeVisible()
    }
  )

  test(
    'a search without matches offers a way back',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const term = TEST_DATA.noMatchTerm

      await openRoute(page, ROUTES.home)
      const homeHeadings = await readPageHeadings(page)
      await openSearch(page)
      await submitSearch(page, term)
      await expect(page).toHaveURL(atPath(ROUTES.search(term)))

      await expect(searchPage.emptyTitle(page, term)).toBeVisible()
      await expect(productList.tiles(page)).toHaveCount(0)

      await searchPage.emptyCta(page).click()
      await expectHomePage(page, homeHeadings)
    }
  )

  test(
    'picking a search word puts it in the box and suggests its products',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      await openSearch(page)
      await typeInSearch(page, SEARCH_PREFIX)

      const word = await readOtherSearchWord(page, SEARCH_PREFIX)
      const names = await pickSearchWord(page, word)
      await expect(searchPopup.input(page)).toHaveValue(word)
      await expectSearchProducts(page, names)
    }
  )

  test(
    'Escape closes the search and keeps the shopper on the page',
    { tag: ['@desktop', '@mobile', '@priority-low', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)
      const url = page.url()

      await openSearch(page)
      await typeInSearch(page, SEARCH_PREFIX)
      await expect(searchPopup.products(page)).not.toHaveCount(0)

      await page.keyboard.press('Escape')
      await expect(searchPopup.dialog(page)).toBeHidden()
      await expect(page).toHaveURL(url)
    }
  )
})
