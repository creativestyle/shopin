/**
 * Filtering a category: by keyboard at 320 CSS px (in the filter drawer) and at desktop width (in a toolbar
 * dropdown, on search results too), the page stays where it was scrolled to and the live result count says how
 * many products the filters leave. Also the price range by typed amounts and by the slider, Sale only, Clear all
 * and Reset all, a filter applied on a later page, and a list the filters leave empty.
 */

import {
  ITEMS_PER_PAGE,
  SEARCH_PARAM_FILTERS,
  SEARCH_PARAM_PAGE,
  SEARCH_PARAM_PRICE_MIN,
} from '@config/constants'
import { expect, test } from '../support/fixtures'
import {
  applyDropdownFilterByKeyboard,
  applyFilter,
  applyFilterByKeyboard,
  applySaleOnly,
  categoryPage,
  expectListedPricesWithin,
  expectListedProductsDiscounted,
  expectPagination,
  expectResultCountOfList,
  expectScrolledTo,
  hasSearchParam,
  openFilterDrawer,
  openPriceFilter,
  openRoute,
  productList,
  removeFilterByKeyboard,
  scrollToListingToolbar,
  typePrice,
  withoutFilters,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']

test.describe('Filtering', { tag: '@browse' }, () => {
  test.describe('at 320 CSS px', () => {
    // The narrowest width the storefront reflows to (WCAG 1.4.10)
    test.use({ viewport: { width: 320, height: 640 } })

    test(
      'a filter applied and removed by keyboard in the drawer keeps the scroll position and says how many products are left',
      { tag: ['@mobile', '@priority-high', '@unverified'] },
      async ({ page }) => {
        const { filter } = TEST_DATA.browse
        await openRoute(page, ROUTES.browseCategory)
        const unfiltered = await expectResultCountOfList(page)
        const scrolled = await scrollToListingToolbar(page)

        await applyFilterByKeyboard(page, filter)
        const chip = categoryPage.activeFilter(
          page,
          filter.facet,
          filter.option
        )
        await expect(chip).toBeVisible()
        expect(await expectResultCountOfList(page)).toBeLessThanOrEqual(
          unfiltered
        )
        await expectScrolledTo(page, scrolled)

        await removeFilterByKeyboard(page, chip)
        await expect(categoryPage.resultCount(page, unfiltered)).toHaveCount(1)
        await expectScrolledTo(page, scrolled)
      }
    )
  })

  test.describe('in a tall window', () => {
    // Full HD: the window is taller than an empty list and the header above it
    test.use({ viewport: { width: 1920, height: 1080 } })

    test(
      'removing the filter that left the list empty keeps the scroll position',
      { tag: ['@desktop', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        test.skip(
          !TEST_DATA.priceFilter,
          'the test data names no category with known prices'
        )
        const { gapPrice } = TEST_DATA.priceFilter!
        await openRoute(page, ROUTES.priceFilterCategory!)
        await openPriceFilter(page)
        await typePrice(page, 'min', gapPrice)
        await typePrice(page, 'max', gapPrice)
        await categoryPage.applyFilters(page).click()
        await expect(categoryPage.noResults(page)).toBeVisible()
        const scrolled = await scrollToListingToolbar(page)

        await removeFilterByKeyboard(page, categoryPage.priceFilterChip(page))

        await expect(productList.tiles(page)).not.toHaveCount(0)
        await expectScrolledTo(page, scrolled)
      }
    )
  })

  test(
    'a filter applied and removed by keyboard in a toolbar dropdown keeps the scroll position and says how many products are left',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page }) => {
      const { dropdownFilter } = TEST_DATA.browse
      await openRoute(page, ROUTES.browseCategory)
      const unfiltered = await expectResultCountOfList(page)
      const scrolled = await scrollToListingToolbar(page)

      await applyDropdownFilterByKeyboard(page, dropdownFilter)
      const chip = categoryPage.activeFilter(
        page,
        dropdownFilter.facet,
        dropdownFilter.option
      )
      await expect(chip).toBeVisible()
      expect(await expectResultCountOfList(page)).toBeLessThanOrEqual(
        unfiltered
      )
      await expectScrolledTo(page, scrolled)

      await removeFilterByKeyboard(page, chip)
      await expect(categoryPage.resultCount(page, unfiltered)).toHaveCount(1)
      await expectScrolledTo(page, scrolled)
    }
  )

  test(
    'on the search page, a filter applied and removed by keyboard keeps the scroll position and says how many products are left',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page }) => {
      const { searchFilter } = TEST_DATA
      await openRoute(page, ROUTES.search(TEST_DATA.searchTerm))
      const unfiltered = await expectResultCountOfList(page)
      const scrolled = await scrollToListingToolbar(page)

      await applyDropdownFilterByKeyboard(page, searchFilter)
      const chip = categoryPage.activeFilter(
        page,
        searchFilter.facet,
        searchFilter.option
      )
      await expect(chip).toBeVisible()
      expect(await expectResultCountOfList(page)).toBeLessThanOrEqual(
        unfiltered
      )
      await expectScrolledTo(page, scrolled)

      await removeFilterByKeyboard(page, chip)
      await expect(categoryPage.resultCount(page, unfiltered)).toHaveCount(1)
      await expectScrolledTo(page, scrolled)
    }
  )

  test(
    'the same typed lowest and highest price lists only the products at that price, and its chip takes the range off',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !TEST_DATA.priceFilter,
        'the test data names no category with known prices'
      )
      const { exactPrice } = TEST_DATA.priceFilter!
      await openRoute(page, ROUTES.priceFilterCategory!)
      const unfiltered = await expectResultCountOfList(page)

      await openPriceFilter(page)
      await typePrice(page, 'min', exactPrice)
      await typePrice(page, 'max', exactPrice)
      await categoryPage.applyFilters(page).click()
      await expect(categoryPage.filterDrawer(page)).toBeHidden()

      await expectListedPricesWithin(page, { min: exactPrice, max: exactPrice })
      expect(await expectResultCountOfList(page)).toBeLessThan(unfiltered)
      await categoryPage.priceFilterChip(page).click()
      await expect(page).toHaveURL(withoutFilters)
      await expect(categoryPage.resultCount(page, unfiltered)).toHaveCount(1)
    }
  )

  test(
    'the price slider moved by keyboard lists only the products from its lowest price up',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.browseCategory)
      await openPriceFilter(page)

      const handle = categoryPage.priceHandle(page, 'min')
      await handle.focus()
      await page.keyboard.press('PageUp')
      await expect(page).toHaveURL(hasSearchParam(SEARCH_PARAM_PRICE_MIN))
      // Test data, not a check: where the slider's steps lead depends on the catalog
      const min = Number(
        new URL(page.url()).searchParams.get(SEARCH_PARAM_PRICE_MIN)
      )
      await expect(handle).toHaveAttribute('aria-valuenow', String(min))
      await categoryPage.applyFilters(page).click()
      await expect(categoryPage.filterDrawer(page)).toBeHidden()

      await expect(categoryPage.priceFilterChip(page)).toBeVisible()
      await expectListedPricesWithin(page, { min })
      await expectResultCountOfList(page)
    }
  )

  test(
    'Sale only lists only discounted products, and its chip takes it off',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.browseCategory)
      const unfiltered = await expectResultCountOfList(page)

      await applySaleOnly(page)
      await expect(categoryPage.saleOnlyChip(page)).toBeVisible()
      await expectListedProductsDiscounted(page)
      expect(await expectResultCountOfList(page)).toBeLessThanOrEqual(
        unfiltered
      )

      await categoryPage.saleOnlyChip(page).click()
      await expect(page).toHaveURL(withoutFilters)
      await expect(categoryPage.resultCount(page, unfiltered)).toHaveCount(1)
    }
  )

  test(
    'Clear all filters takes every filter off and lists the whole category again',
    { tag: TAGS },
    async ({ page }) => {
      const { filter } = TEST_DATA.browse
      await openRoute(page, ROUTES.browseCategory)
      const unfiltered = await expectResultCountOfList(page)
      await applyFilter(page, filter)
      await applySaleOnly(page)
      await expect(
        categoryPage.activeFilter(page, filter.facet, filter.option)
      ).toBeVisible()
      await expect(categoryPage.saleOnlyChip(page)).toBeVisible()

      await categoryPage.clearAll(page).click()

      await expect(page).toHaveURL(withoutFilters)
      await expect(categoryPage.clearAll(page)).toBeHidden()
      await expect(categoryPage.resultCount(page, unfiltered)).toHaveCount(1)
      await expectResultCountOfList(page)
    }
  )

  test(
    'Reset all in the filter drawer takes every filter off',
    { tag: TAGS },
    async ({ page }) => {
      const { filter } = TEST_DATA.browse
      await openRoute(page, ROUTES.browseCategory)
      const unfiltered = await expectResultCountOfList(page)
      await applyFilter(page, filter)
      await applySaleOnly(page)

      await openFilterDrawer(page)
      await categoryPage.resetAll(page).click()
      await expect(page).toHaveURL(withoutFilters)
      await expect(categoryPage.saleOnly(page)).not.toBeChecked()
      await categoryPage.applyFilters(page).click()
      await expect(categoryPage.filterDrawer(page)).toBeHidden()

      await expect(
        categoryPage.activeFilter(page, filter.facet, filter.option)
      ).toBeHidden()
      await expect(categoryPage.resultCount(page, unfiltered)).toHaveCount(1)
    }
  )

  test(
    'a filter applied on a later page lists its products from their first page',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !TEST_DATA.pagedCategoryPath,
        'the test data names no category listing more than one page'
      )
      const { filter } = TEST_DATA.browse
      await openRoute(page, ROUTES.pagedCategoryPage(2)!)
      await expect(productList.tiles(page)).not.toHaveCount(0)

      await applyFilter(page, filter)

      await expect(page).toHaveURL(hasSearchParam(SEARCH_PARAM_FILTERS))
      await expect(page).not.toHaveURL(hasSearchParam(SEARCH_PARAM_PAGE))
      const count = await expectResultCountOfList(page)
      await expectPagination(page, Math.ceil(count / ITEMS_PER_PAGE))
    }
  )

  test(
    'a price range no product costs shows that none is found, and the count says so',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !TEST_DATA.priceFilter,
        'the test data names no category with known prices'
      )
      const { gapPrice } = TEST_DATA.priceFilter!
      await openRoute(page, ROUTES.priceFilterCategory!)
      await expectResultCountOfList(page)

      await openPriceFilter(page)
      await typePrice(page, 'min', gapPrice)
      await typePrice(page, 'max', gapPrice)
      await expect(categoryPage.resultCount(page, 0)).toHaveCount(1)
      await categoryPage.applyFilters(page).click()
      await expect(categoryPage.filterDrawer(page)).toBeHidden()

      await expect(categoryPage.noResults(page)).toBeVisible()
      await expect(productList.tiles(page)).toHaveCount(0)
      await categoryPage.clearAll(page).click()
      await expect(page).toHaveURL(withoutFilters)
      await expect(productList.tiles(page)).not.toHaveCount(0)
    }
  )
})
