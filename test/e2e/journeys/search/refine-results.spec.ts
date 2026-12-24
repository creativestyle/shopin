/**
 * Refining search results: a facet, a price range and Sale only each narrow a
 * term's results and show as an applied filter that one click removes; Clear
 * all filters removes every one and keeps the term; each sort order a search
 * offers orders the results, and best match returns to the default.
 */

import {
  SEARCH_PARAM_QUERY,
  SEARCH_PARAM_SORT,
  SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
  defaultSort,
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
  expectSortedBy,
  openRoute,
  readSearchResultCount,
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

  for (const sort of SORT_OPTIONS_BY_LISTING.search.filter(
    (option) => option !== defaultSort('search')
  )) {
    test(
      `sorting by ${sort} orders the results and keeps the term`,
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
    'choosing best match again lists by the default order and keeps the term',
    { tag: SORT_TAGS },
    async ({ page }) => {
      const { term } = TEST_DATA.refinableSearch
      await openRoute(page, ROUTES.search(term))
      await chooseSort(page, SORT_OPTIONS.PRICE_ASC)
      await expect(page).toHaveURL(
        withSearchParam(SEARCH_PARAM_SORT, SORT_OPTIONS.PRICE_ASC)
      )

      await chooseSort(page, SORT_OPTIONS.BEST_MATCH)

      await expect(page).toHaveURL(withoutSearchParam(SEARCH_PARAM_SORT))
      await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_QUERY, term))
    }
  )
})
