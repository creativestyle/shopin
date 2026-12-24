/**
 * Refining search results: a facet, a price range and Sale only each narrow a
 * term's results and show as an applied filter that one click removes; Clear
 * all filters removes every one and keeps the term; each price and name sort
 * orders the results, newest shows in the sort control and the URL, and best
 * match brings back the first results.
 */

import {
  SEARCH_PARAM_QUERY,
  SEARCH_PARAM_SORT,
  SORT_OPTIONS,
} from '@config/constants'
import { expect, test } from '../support/fixtures'
import {
  applyFilter,
  applyInnerPriceRange,
  applySaleOnly,
  categoryPage,
  chooseSort,
  expectFilteredList,
  expectOnlyReducedPrices,
  expectPricesWithin,
  expectSearchResults,
  expectSortedBy,
  openRoute,
  readSearchResultCount,
  readSearchResults,
  searchPage,
  withoutSearchParam,
  withSearchParam,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

const FILTER_TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']
const SORT_TAGS = ['@desktop', '@priority-medium', '@unverified']

test.describe('Refining search results', { tag: '@search' }, () => {
  test(
    'a facet narrows the results, shows as an applied filter and goes with one click',
    { tag: FILTER_TAGS },
    async ({ page }) => {
      const { term, filter } = TEST_DATA.refinableSearch
      const { facet, option } = filter
      await openRoute(page, ROUTES.search(term))
      const count = await readSearchResultCount(page, term)

      const applied = await applyFilter(page, filter)
      await expect(categoryPage.activeFilter(page, facet, option)).toBeVisible()
      await expectFilteredList(page, applied)
      await expect
        .poll(() => readSearchResultCount(page, term))
        .toBeLessThan(count)
      await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_QUERY, term))

      await categoryPage.activeFilter(page, facet, option).click()
      await expect(categoryPage.activeFilters(page)).toHaveCount(0)
      await expect(searchPage.resultHeading(page, term, count)).toBeVisible()
    }
  )

  test(
    'a price range narrows the results to prices within it, shows as an applied filter and goes with one click',
    { tag: FILTER_TAGS },
    async ({ page }) => {
      const { term } = TEST_DATA.refinableSearch
      await openRoute(page, ROUTES.search(term))
      const count = await readSearchResultCount(page, term)

      const bounds = await applyInnerPriceRange(page)
      await expectPricesWithin(page, bounds)
      await expect(categoryPage.priceFilter(page)).toBeVisible()

      await categoryPage.priceFilter(page).click()
      await expect(categoryPage.activeFilters(page)).toHaveCount(0)
      await expect(searchPage.resultHeading(page, term, count)).toBeVisible()
    }
  )

  test(
    'Sale only lists only reduced products, shows as an applied filter and goes with one click',
    { tag: FILTER_TAGS },
    async ({ page }) => {
      const { term } = TEST_DATA.refinableSearch
      await openRoute(page, ROUTES.search(term))
      const count = await readSearchResultCount(page, term)

      await applySaleOnly(page)
      await expect(categoryPage.saleOnlyFilter(page)).toBeVisible()
      await expectOnlyReducedPrices(page)

      await categoryPage.saleOnlyFilter(page).click()
      await expect(categoryPage.activeFilters(page)).toHaveCount(0)
      await expect(searchPage.resultHeading(page, term, count)).toBeVisible()
    }
  )

  test(
    'Clear all filters removes every applied filter and keeps the term',
    { tag: FILTER_TAGS },
    async ({ page }) => {
      const { term, filter } = TEST_DATA.refinableSearch
      await openRoute(page, ROUTES.search(term))
      const count = await readSearchResultCount(page, term)
      await applyFilter(page, filter)
      await applySaleOnly(page)
      await expect(categoryPage.activeFilters(page)).toHaveCount(2)

      await categoryPage.clearAllFilters(page).click()

      await expect(categoryPage.activeFilters(page)).toHaveCount(0)
      await expect(searchPage.resultHeading(page, term, count)).toBeVisible()
      await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_QUERY, term))
    }
  )

  for (const sort of [
    SORT_OPTIONS.PRICE_ASC,
    SORT_OPTIONS.PRICE_DESC,
    SORT_OPTIONS.NAME_ASC,
    SORT_OPTIONS.NAME_DESC,
  ] as const) {
    test(
      `sorting by ${sort} orders the results by it and keeps the term`,
      { tag: SORT_TAGS },
      async ({ page }) => {
        const { term } = TEST_DATA.refinableSearch
        await openRoute(page, ROUTES.search(term))

        await chooseSort(page, sort)

        await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_SORT, sort))
        await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_QUERY, term))
        await expectSortedBy(page, sort)
      }
    )
  }

  test(
    'sorting by newest names that order in the sort control and the URL, and keeps the term',
    { tag: SORT_TAGS },
    async ({ page }) => {
      const { term } = TEST_DATA.refinableSearch
      await openRoute(page, ROUTES.search(term))

      await chooseSort(page, SORT_OPTIONS.NEWEST)

      await expect(page).toHaveURL(
        withSearchParam(SEARCH_PARAM_SORT, SORT_OPTIONS.NEWEST)
      )
      await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_QUERY, term))
    }
  )

  test(
    'choosing best match again lists the first results as before and keeps the term',
    { tag: SORT_TAGS },
    async ({ page }) => {
      const { term } = TEST_DATA.refinableSearch
      await openRoute(page, ROUTES.search(term))
      const listed = await readSearchResults(page, term)
      await chooseSort(page, SORT_OPTIONS.PRICE_ASC)
      await expect(page).toHaveURL(
        withSearchParam(SEARCH_PARAM_SORT, SORT_OPTIONS.PRICE_ASC)
      )

      await chooseSort(page, SORT_OPTIONS.BEST_MATCH)

      await expect(page).toHaveURL(withoutSearchParam(SEARCH_PARAM_SORT))
      await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_QUERY, term))
      await expectSearchResults(page, term, listed)
    }
  )
})
