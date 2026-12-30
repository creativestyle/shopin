/**
 * Search: the header search's suggestions lead to a product, a submitted term
 * to its results and a status saying their count (the same results as its URL
 * opens, and in the page the server sends),
 * a synonym to the same results as its term, and a term without matches to an
 * empty state with a way back.
 */

import { ITEMS_PER_PAGE } from '@config/constants'
import { expect, test } from '../support/fixtures'
import {
  atPath,
  chooseSearchProduct,
  expectHomePage,
  expectNamesHoldTermNotSynonym,
  expectPagination,
  expectProductPage,
  expectSearchProducts,
  expectSearchResults,
  openRoute,
  openSearch,
  pickSearchWord,
  productList,
  readOtherSearchWord,
  readPageHeadings,
  readProductHref,
  readSearchResultCount,
  readSearchResults,
  readUniqueProductName,
  searchFromHome,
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
      await expectProductPage(page, href)
    }
  )

  test(
    'submits a term, sees and hears the result count, finds the same results at its URL and opens a result',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      const term = TEST_DATA.searchTerm

      await searchFromHome(page, term)
      const results = await readSearchResults(page, term)
      const { count } = results
      expect(count).toBeGreaterThan(0)
      await expect(searchPage.resultCountStatus(page, count)).toHaveCount(1)
      await expectPagination(page, Math.ceil(count / ITEMS_PER_PAGE))

      await openRoute(page, ROUTES.search(term))
      await expectSearchResults(page, term, results)

      const name = await readUniqueProductName(productList.tiles(page), term)
      const href = await readProductHref(productList.tile(page, name))
      await productList.tile(page, name).click()
      await expectProductPage(page, href)
    }
  )

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test(
      'the results and their count are in the page the server sends',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page }) => {
        const term = TEST_DATA.searchTerm

        await openRoute(page, ROUTES.search(term))

        const count = await readSearchResultCount(page, term)
        expect(count).toBeGreaterThan(0)
        await expect(productList.tiles(page)).toHaveCount(
          Math.min(count, ITEMS_PER_PAGE)
        )
      }
    )
  })

  test(
    'a synonym finds the same products as its search term',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      test.skip(
        !TEST_DATA.searchSynonym,
        'the test data names no search synonym'
      )
      const { term, synonym } = TEST_DATA.searchSynonym!

      await searchFromHome(page, term)
      const results = await readSearchResults(page, term)
      expect(results.count).toBeGreaterThan(0)
      expectNamesHoldTermNotSynonym(results.names, term, synonym)

      await searchFromHome(page, synonym)
      await expectSearchResults(page, synonym, results)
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
