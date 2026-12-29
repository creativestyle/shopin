/**
 * Named locators and page steps shared by journey and smoke specs.
 * Visible text comes from core/i18n through t(), so specs run in any locale.
 */

import {
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  type Response,
} from '@playwright/test'
import {
  ITEMS_PER_PAGE,
  LOCALE_CONFIG,
  SEARCH_PARAM_FILTERS,
  SEARCH_PARAM_ORDER_NUMBER,
  SEARCH_PARAM_PAGE,
  SEARCH_PARAM_PRICE_MAX,
  SEARCH_PARAM_PRICE_MIN,
  SEARCH_PARAM_SALE_ONLY,
  SORT_OPTIONS,
  type SortOption,
} from '@config/constants'
import { BFF_URL, STOREFRONT_URL } from '../../config'
import { INJECTED_FAULT_MESSAGE } from '../../fault-proxy/server'
import {
  gzippedBytes,
  KB,
  ROUTE_FIRST_LOAD_JS_KB,
} from '../../performance/budgets'
import { SIGNS_IN, type Account } from './fixtures'
import type { FaultProxy } from './faults'
import {
  escapeRegExp,
  LOCALE,
  readCount,
  t,
  tCapture,
  tCountPattern,
  tPattern,
  type Locale,
} from './i18n'
import {
  ADDRESS_LINES,
  addressLines,
  ROUTES,
  TEST_DATA,
  type Address,
  type CheckoutStep,
} from './test-data'
import { MOCK_PSP_PAGE } from './test-data/mock'

export const layout = {
  header: (page: Page) => page.getByRole('banner'),
  main: (page: Page) => page.getByRole('main'),
  footer: (page: Page) => page.getByRole('contentinfo'),
  /** The header's cart link, named "Cart" and the badge's item count. */
  cartLink: (page: Page, locale: Locale = LOCALE) =>
    layout.header(page).getByRole('link', {
      name: new RegExp(
        `^${escapeRegExp(t('userMenu.cart', {}, locale))}( \\S+)?$`
      ),
    }),
  /** The header's account link, phone or desktop (one shows per device): named "Account", then the badge's signed-in text when signed in. */
  accountLink: (page: Page, locale: Locale = LOCALE) =>
    layout.header(page).getByRole('link', {
      name: new RegExp(
        `^${escapeRegExp(t('userMenu.account', {}, locale))}( |$)`
      ),
    }),
  /** Every level-1 heading: CMS pages can hold more than one. */
  pageHeadings: (page: Page) => page.getByRole('heading', { level: 1 }),
  /** The page's canonical link in the head: no role reaches head elements, so an attribute. */
  canonical: (page: Page) => page.locator('link[rel="canonical"]'),
}

/** Opens a route with `x-forwarded-host` set to `host` on every request, as openRoute does, and returns the page response's headers. */
export async function openForwardedFor(page: Page, path: string, host: string) {
  await page.setExtraHTTPHeaders({ 'x-forwarded-host': host })
  return openRoute(page, path)
}

/** Reads the first group of `pattern` in a visible element's text: test data, not a check. */
async function readMatch(
  element: Locator,
  pattern: RegExp,
  what: string
): Promise<string> {
  await expect(element).toBeVisible()
  const value = pattern.exec((await element.textContent())?.trim() ?? '')?.[1]
  expect(value, what).toBeTruthy()
  return value ?? ''
}

/** Product cards' links inside `scope`, named after their product. */
const productLinks = (scope: Locator, locale: Locale = LOCALE) =>
  scope.getByRole('link', {
    name: tPattern('productCard.linkAriaLabel', {}, locale),
  })
const productLink = (scope: Locator, name: string, locale: Locale = LOCALE) =>
  scope.getByRole('link', {
    name: t('productCard.linkAriaLabel', { name }, locale),
    exact: true,
  })

// No role marks a price: DecoratedPrice gives the price shown a <data> with its amount
const pricesIn = (scope: Locator) => scope.locator('data[value]')

export const productList = {
  tiles: (page: Page, locale: Locale = LOCALE) =>
    productLinks(layout.main(page), locale),
  tile: (page: Page, name: string, locale: Locale = LOCALE) =>
    productLink(layout.main(page), name, locale),
  pagination: (page: Page) =>
    layout.main(page).getByRole('navigation', {
      name: t('pagination.ariaLabel'),
      exact: true,
    }),
  prices: (page: Page) => pricesIn(layout.main(page)),
}

const productLinkLabel = tCapture('productCard.linkAriaLabel', 'name')
const PRODUCT_HREF = /\/p\/[^/?#]+/

/** The product names of product links, in the order the page shows them: test data, not a check. */
async function readProductNames(links: Locator): Promise<string[]> {
  const labels = await links.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('aria-label') ?? '')
  )
  return labels.map((label) => productLinkLabel.exec(label)?.[1] ?? '')
}

const wishlistToggleName = new RegExp(
  `^(${escapeRegExp(t('product.buyBox.wishlistSaveAria'))}|${escapeRegExp(t('product.buyBox.wishlistRemoveAria'))})$`
)

/** Product cards inside `scope` (a category, the wishlist), each an article named after its product. */
export const productCards = {
  card: (scope: Locator, name: string) =>
    scope.getByRole('article', { name, exact: true }),
  /** The card's heart, pressed while its product is on the wishlist. */
  wishlistToggle: (scope: Locator, name: string) =>
    productCards
      .card(scope, name)
      .getByRole('button', { name: wishlistToggleName }),
  addToBasket: (scope: Locator, name: string) =>
    productCards
      .card(scope, name)
      .getByRole('button', { name: t('product.buyBox.addToBasket') }),
  /** The card's product image, named by its alt text. */
  image: (scope: Locator, name: string, alt: string) =>
    productCards.card(scope, name).getByRole('img', { name: alt, exact: true }),
}

/** A product name used once among the links and containing `containing` (any case), to open it by name. */
export async function readUniqueProductName(
  links: Locator,
  containing = ''
): Promise<string> {
  await expect(links).not.toHaveCount(0)
  // Test data, not a check: any product the list shows will do
  const names = await readProductNames(links)
  const name = names.find(
    (candidate) =>
      candidate.toLowerCase().includes(containing.toLowerCase()) &&
      names.indexOf(candidate) === names.lastIndexOf(candidate)
  )
  expect(
    name,
    `a product name used once and containing "${containing}" among ${names.join(', ')}`
  ).toBeTruthy()
  return name ?? ''
}

/** The product page a product link leads to. */
export async function readProductHref(link: Locator): Promise<string> {
  const href = await link.getAttribute('href')
  expect(href, 'product link').toMatch(PRODUCT_HREF)
  return href ?? ''
}

// Playwright's role selectors ignore `inert`; the phone menu keeps its other levels in the DOM as inert
const outsideInert = (page: Page) => page.locator(':not([inert], [inert] *)')

/** The main navigation: links in the header on desktop, a menu sheet on the phone. */
export const mainNavigation = {
  link: (page: Page, name: string) =>
    layout.header(page).getByRole('link', { name, exact: true }),
  logo: (page: Page) =>
    layout
      .header(page)
      .getByRole('link', { name: t('common.logoHomeLink'), exact: true }),
  menuButton: (page: Page, locale: Locale = LOCALE) =>
    layout.header(page).getByRole('button', {
      name: t('common.toggleMobileMenu', {}, locale),
      exact: true,
    }),
  menu: (page: Page, locale: Locale = LOCALE) =>
    page.getByRole('dialog', {
      name: t('common.navigation', {}, locale),
      exact: true,
    }),
  /** An entry with subcategories: a button that opens its level of the menu. */
  menuEntry: (page: Page, name: string) =>
    mainNavigation
      .menu(page)
      .getByRole('button', { name, exact: true })
      .and(outsideInert(page)),
  viewAll: (page: Page) =>
    mainNavigation
      .menu(page)
      .getByRole('link', { name: t('common.viewAll'), exact: true })
      .and(outsideInert(page)),
  /** Links of the phone menu whose name matches `name`. */
  links: (page: Page, name: RegExp) =>
    mainNavigation.menu(page).getByRole('link', { name }),
  /** The desktop mega menu: subcategories of the hovered entry, a navigation named after it. */
  megaMenu: (page: Page, name: string) =>
    page.getByRole('navigation', { name, exact: true }),
}

/** Opens the phone menu. */
export async function openPhoneMenu(page: Page) {
  await clickUntilVisible(
    mainNavigation.menuButton(page),
    mainNavigation.menu(page)
  )
}

/** The frame around every page: the header's logo, and the copyright the footer shows without CMS data. */
export const siteFrame = {
  logo: mainNavigation.logo,
  fallbackCopyright: (page: Page) =>
    layout.footer(page).getByText(t('legalBar.copyright'), { exact: true }),
}

/** Clicks a server-rendered opener until `opened` shows: a click before hydration does nothing. */
async function clickUntilVisible(opener: Locator, opened: Locator) {
  await expect(async () => {
    if (!(await opened.isVisible())) {
      await opener.click()
    }
    await expect(opened).toBeVisible({ timeout: 1_000 })
  }).toPass()
}

/** Opens the desktop mega menu of a main-navigation entry with subcategories by hovering it. */
async function openMegaMenu(page: Page, name: string) {
  await expect(async () => {
    // A hover before hydration does nothing; the pointer leaves and comes back to retry
    await mainNavigation.logo(page).hover()
    await mainNavigation.link(page, name).hover()
    await expect(mainNavigation.megaMenu(page, name)).toBeVisible({
      timeout: 1_000,
    })
  }).toPass()
}

/** Opens the main menu: the test-data entry's mega menu on desktop, the menu sheet on the phone. */
export async function openMainMenu(page: Page, isMobile: boolean) {
  if (isMobile) {
    await openPhoneMenu(page)
    return
  }
  await openMegaMenu(page, TEST_DATA.browse.navigationItem)
}

/** Opens a main-navigation entry with subcategories: its link on desktop, its "View all" in the phone menu. */
export async function openFromNavigation(
  page: Page,
  name: string,
  isMobile: boolean
) {
  if (!isMobile) {
    await mainNavigation.link(page, name).click()
    // The pointer leaves the menu, as a shopper's does; until then its subcategories cover the page
    await mainNavigation.logo(page).hover()
    return
  }
  await openPhoneMenu(page)
  await mainNavigation.menuEntry(page, name).click()
  await mainNavigation.viewAll(page).click()
  await expect(mainNavigation.menu(page)).toBeHidden()
}

/** A language as the switcher names it, in its own language: English, Deutsch. */
const languageName = (locale: Locale) => LOCALE_CONFIG[locale].nativeName

/** The language switcher of the header (desktop) and of the Region & Language block (phone menu, footer). */
export const languageSwitcher = {
  headerOpener: (page: Page, locale: Locale = LOCALE) =>
    layout.header(page).getByRole('button', {
      name: t('languageSwitcher.ariaLabel', {}, locale),
      exact: true,
    }),
  /** The Region & Language block's opener inside `scope`, named after the language shown. */
  blockOpener: (scope: Locator, locale: Locale = LOCALE) =>
    scope.getByRole('button', {
      name: t(
        'languageSwitcher.current',
        { language: languageName(locale) },
        locale
      ),
      exact: true,
    }),
  list: (scope: Locator, locale: Locale = LOCALE) =>
    scope.getByRole('listbox', {
      name: t('languageSwitcher.ariaLabel', {}, locale),
      exact: true,
    }),
  /** The option of the language `to`, in the open list of a page shown in `from`. */
  option: (scope: Locator, to: Locale, from: Locale = LOCALE) =>
    languageSwitcher
      .list(scope, from)
      .getByRole('option', { name: languageName(to), exact: true }),
}

/** Checks the page's document language is `locale`. */
export async function expectStorefrontLanguage(page: Page, locale: Locale) {
  await expect(page.locator('html')).toHaveAttribute('lang', locale)
}

/** Switches the page from `from` to `to` through the header's switcher on desktop, the menu's on the phone, and waits for `path` in `to`. */
export async function switchLanguage(
  page: Page,
  { from, to, path }: { from: Locale; to: Locale; path: string },
  isMobile: boolean
) {
  if (isMobile) {
    const menu = mainNavigation.menu(page, from)
    await clickUntilVisible(mainNavigation.menuButton(page, from), menu)
    await clickUntilVisible(
      languageSwitcher.blockOpener(menu, from),
      languageSwitcher.list(menu, from)
    )
    await languageSwitcher.option(menu, to, from).click()
  } else {
    const header = layout.header(page)
    await clickUntilVisible(
      languageSwitcher.headerOpener(page, from),
      languageSwitcher.list(header, from)
    )
    await languageSwitcher.option(header, to, from).click()
  }
  // A hard navigation after a slug lookup: the navigation timeout, not the expect one
  await page.waitForURL(atPath(path))
  await expectStorefrontLanguage(page, to)
}

/** Checks the result list's pagination shows its first page of `totalPages`, or is absent with one page. */
export async function expectPagination(page: Page, totalPages: number) {
  if (totalPages <= 1) {
    await expect(productList.pagination(page)).toBeHidden()
    return
  }
  await expect(
    productList
      .pagination(page)
      .getByText(t('pagination.pageOf', { currentPage: 1, totalPages }), {
        exact: true,
      })
  ).toBeVisible()
}

const startsWith = (text: string) => new RegExp(`^${escapeRegExp(text)}`)
const h1 = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name })

// What only each route renders: the CMS catch-all would answer a removed route
// with a generic page, so a route check looks for these, not just any page

export const categoryPage = {
  sortBy: (page: Page, locale: Locale = LOCALE) =>
    page.getByRole('combobox', {
      name: t('productCollection.topbar.sortBy', {}, locale),
    }),
  /** The open sort menu: the page's only listbox while it is open. */
  sortMenu: (page: Page) => page.getByRole('listbox'),
  /** The options of the open sort menu, in the order it lists them. */
  sortOptions: (page: Page) => categoryPage.sortMenu(page).getByRole('option'),
  sortOption: (page: Page, option: SortOption) =>
    page.getByRole('option', { name: sortLabel(option), exact: true }),
  allFilters: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('productCollection.topbar.allFilters'),
      exact: true,
    }),
  filterDrawer: (page: Page) =>
    page.getByRole('dialog', {
      name: t('productCollection.filters.drawerTitle'),
      exact: true,
    }),
  /** A facet's section in the drawer, by the label the integration gives it; once chosen, its options follow. */
  facet: (page: Page, facet: string) =>
    categoryPage.filterDrawer(page).getByRole('button', {
      name: new RegExp(`^${escapeRegExp(facet)}( \\(\\d+\\): .+)?$`),
    }),
  /** A facet option's checkbox, named by its label and product count. */
  facetOption: (page: Page, option: string) =>
    categoryPage
      .filterDrawer(page)
      .getByRole('checkbox', { name: facetOptionLabel(option) }),
  facetOptionText: (page: Page, option: string) =>
    categoryPage.filterDrawer(page).getByText(facetOptionLabel(option)),
  applyFilters: (page: Page) =>
    categoryPage.filterDrawer(page).getByRole('button', {
      name: t('productCollection.filters.applyFilters'),
      exact: true,
    }),
  /** The applied-filter chip, a button that removes it. */
  activeFilter: (page: Page, facet: string, option: string) =>
    layout.main(page).getByRole('button', {
      name: t('productCollection.filters.removeChipAria', {
        name: `${facet}: ${option}`,
      }),
      exact: true,
    }),
  /** The chip of the applied price filter, whatever its range. */
  priceFilterChip: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: chipName(`${t('productCollection.filters.priceRange')}: .+`),
    }),
  saleOnlyChip: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('productCollection.filters.removeChipAria', {
        name: t('productCollection.filters.saleOnly'),
      }),
      exact: true,
    }),
  clearAll: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('productCollection.filters.clearAll'),
      exact: true,
    }),
  /** What the list shows when the filters leave no product: a paragraph, as the result count may say the same. */
  noResults: (page: Page) =>
    layout
      .main(page)
      .getByRole('paragraph')
      .filter({
        hasText: new RegExp(
          `^${escapeRegExp(t('productCollection.filters.noResultsTitle'))}$`
        ),
      }),
  /** The live region saying how many products the filters leave; with `count`, only while it says that many. */
  resultCount: (page: Page, count?: number) =>
    layout
      .main(page)
      .getByRole('status')
      .filter({
        hasText:
          count === undefined
            ? tCountPattern(RESULT_COUNT)
            : new RegExp(`^${escapeRegExp(t(RESULT_COUNT, { count }))}$`),
      }),
  /** A facet's dropdown in the toolbar (desktop only), by the facet's label. */
  facetDropdown: (page: Page, facet: string) =>
    layout.main(page).getByRole('button', { name: facet, exact: true }),
  /** The open facet dropdown: the page's only menu while it is open. */
  facetMenu: (page: Page) => page.getByRole('menu'),
  /** An option of the open facet dropdown, by its label: a menu item, or a checkbox item where it says it is chosen. */
  facetMenuOption: (page: Page, option: string) => {
    const name = new RegExp(`^${escapeRegExp(option)}( \\(\\d+\\))?$`)
    const menu = categoryPage.facetMenu(page)
    return menu
      .getByRole('menuitem', { name })
      .or(menu.getByRole('menuitemcheckbox', { name }))
  },
  /** The drawer's price range section; once chosen, its slider and fields follow. */
  priceSection: (page: Page) =>
    categoryPage.filterDrawer(page).getByRole('button', {
      name: new RegExp(
        `^${escapeRegExp(t('productCollection.filters.priceRange'))}(: .+)?$`
      ),
    }),
  /** The drawer's field for the lowest or highest price, named by its label and the currency. */
  priceField: (page: Page, bound: PriceBound) =>
    categoryPage.filterDrawer(page).getByRole('spinbutton', {
      name: new RegExp(`^${escapeRegExp(t(PRICE_FIELD[bound]))} \\(\\w+\\)$`),
    }),
  /** The price slider's handle for the lowest or highest price. */
  priceHandle: (page: Page, bound: PriceBound) =>
    categoryPage.filterDrawer(page).getByRole('slider', {
      name: t(`${PRICE_FIELD[bound]}Handle`),
      exact: true,
    }),
  saleOnly: (page: Page) =>
    categoryPage.filterDrawer(page).getByRole('switch', {
      name: t('productCollection.filters.saleOnly'),
      exact: true,
    }),
  resetAll: (page: Page) =>
    categoryPage.filterDrawer(page).getByRole('button', {
      name: t('productCollection.filters.resetAll'),
      exact: true,
    }),
}

const RESULT_COUNT = 'productCollection.filters.resultCount'

type PriceBound = 'min' | 'max'
const PRICE_FIELD: Record<PriceBound, string> = {
  min: 'productCollection.filters.priceMin',
  max: 'productCollection.filters.priceMax',
}

/** The name of a chip that removes the filter `filterPattern` (a pattern source) names. */
const chipName = (filterPattern: string) => {
  const [before = '', after = ''] = t(
    'productCollection.filters.removeChipAria',
    { name: '\u0000' }
  ).split('\u0000')
  return new RegExp(
    `^${escapeRegExp(before)}${filterPattern}${escapeRegExp(after)}$`
  )
}

const facetOptionLabel = (option: string) =>
  new RegExp(`^${escapeRegExp(option)} \\((\\d+)\\)$`)

export interface AppliedFilter {
  /** Products the list showed before the filter. */
  listedBefore: number
  /** What the drawer counted for the option: products, or variants on some integrations. */
  optionCount: number
}

/** Applies one facet option in the filter drawer. */
export async function applyFilter(
  page: Page,
  { facet, option }: { facet: string; option: string }
): Promise<AppliedFilter> {
  await expect(productList.tiles(page)).not.toHaveCount(0)
  // Test data, not a check: what the list shows depends on the catalog
  const listedBefore = await productList.tiles(page).count()
  await categoryPage.allFilters(page).click()
  await expect(categoryPage.filterDrawer(page)).toBeVisible()
  await categoryPage.facet(page, facet).click()
  const count = await readMatch(
    categoryPage.facetOptionText(page, option),
    facetOptionLabel(option),
    `product count of ${facet}: ${option}`
  )

  await categoryPage.facetOption(page, option).click()
  await expect(categoryPage.facetOption(page, option)).toBeChecked()
  await categoryPage.applyFilters(page).click()
  await expect(categoryPage.filterDrawer(page)).toBeHidden()
  return { listedBefore, optionCount: Number(count) }
}

/** Checks the list shows fewer products than before the filter, but some, and no more than the option counted. */
export async function expectFilteredList(
  page: Page,
  { listedBefore, optionCount }: AppliedFilter
) {
  const listed = () => productList.tiles(page).count()
  await expect
    .poll(listed, { message: 'filter narrows the list' })
    .toBeLessThan(listedBefore)
  await expect
    .poll(listed, { message: 'filter keeps products' })
    .toBeGreaterThan(0)
  await expect
    .poll(listed, { message: 'no more products than the option counted' })
    .toBeLessThanOrEqual(Math.min(optionCount, ITEMS_PER_PAGE))
}

/** Reads how many products the filters leave, as the result count says: test data, not a check. */
export async function readResultCount(page: Page): Promise<number> {
  const status = categoryPage.resultCount(page)
  await expect(status).toHaveCount(1)
  const count = readCount(RESULT_COUNT, (await status.textContent()) ?? '')
  expect(count, 'the result count says a number of products').toBeDefined()
  return count ?? 0
}

/** Checks the result count says how many products the list holds (every one of them, while they fit on one page), and returns it. */
export async function expectResultCountOfList(page: Page): Promise<number> {
  let count = 0
  await expect(async () => {
    count = await readResultCount(page)
    await expect(productList.tiles(page)).toHaveCount(
      Math.min(count, ITEMS_PER_PAGE),
      { timeout: 1_000 }
    )
  }).toPass()
  return count
}

/** Scrolls the listing's toolbar to the top of the window, just below the sticky top bar, and returns how far down the page is: filtering from there must leave it there. */
export async function scrollToListingToolbar(page: Page): Promise<number> {
  const toolbarButton = categoryPage.allFilters(page)
  await expect(toolbarButton).toBeVisible()
  const scrolled = await toolbarButton.evaluate((element) => {
    const topBar =
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--top-bar-height'
        )
      ) || 0
    window.scrollTo(
      0,
      element.getBoundingClientRect().top + window.scrollY - topBar - 16
    )
    return window.scrollY
  })
  expect(scrolled, 'the page scrolls past its top').toBeGreaterThan(0)
  return scrolled
}

/** Checks, retrying, that the page is scrolled `y` down: a navigation that took it back to the top fails this. */
export async function expectScrolledTo(page: Page, y: number) {
  await expect
    .poll(() => page.evaluate(() => window.scrollY), {
      message: 'the page stays where it was scrolled to',
    })
    .toBeCloseTo(y, 0)
}

/** Applies one facet option in the filter drawer by keyboard alone: opens the drawer, expands the facet, checks the option with Space and applies; focus returns to the drawer's opener. */
export async function applyFilterByKeyboard(
  page: Page,
  { facet, option }: { facet: string; option: string }
) {
  await categoryPage.allFilters(page).focus()
  await page.keyboard.press('Enter')
  await expect(categoryPage.filterDrawer(page)).toBeVisible()
  await categoryPage.facet(page, facet).focus()
  await page.keyboard.press('Enter')
  await categoryPage.facetOption(page, option).focus()
  await page.keyboard.press('Space')
  await expect(categoryPage.facetOption(page, option)).toBeChecked()
  await categoryPage.applyFilters(page).focus()
  await page.keyboard.press('Enter')
  await expect(categoryPage.filterDrawer(page)).toBeHidden()
  await expect(categoryPage.allFilters(page)).toBeFocused()
}

/** Chooses one option of a toolbar facet dropdown (desktop) by keyboard alone: opens it with Enter, chooses the option with Enter and closes it with Escape; focus returns to the dropdown. */
export async function applyDropdownFilterByKeyboard(
  page: Page,
  { facet, option }: { facet: string; option: string }
) {
  const dropdown = categoryPage.facetDropdown(page, facet)
  await dropdown.focus()
  await page.keyboard.press('Enter')
  await expect(categoryPage.facetMenu(page)).toBeVisible()
  await categoryPage.facetMenuOption(page, option).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(hasSearchParam(SEARCH_PARAM_FILTERS))
  await page.keyboard.press('Escape')
  await expect(categoryPage.facetMenu(page)).toBeHidden()
  await expect(dropdown).toBeFocused()
}

/** Removes an applied filter with Enter on its chip. */
export async function removeFilterByKeyboard(page: Page, chip: Locator) {
  await chip.focus()
  await page.keyboard.press('Enter')
  await expect(chip).toBeHidden()
}

/** Opens the filter drawer. */
export async function openFilterDrawer(page: Page) {
  await clickUntilVisible(
    categoryPage.allFilters(page),
    categoryPage.filterDrawer(page)
  )
}

/** Opens the filter drawer with its price range section expanded. */
export async function openPriceFilter(page: Page) {
  await openFilterDrawer(page)
  await categoryPage.priceSection(page).click()
  await expect(categoryPage.priceField(page, 'min')).toBeVisible()
}

/** Types an amount in cents (two decimal places) into the drawer's lowest or highest price field, applies it with Enter and waits for the URL to carry it. */
export async function typePrice(
  page: Page,
  bound: PriceBound,
  priceInCents: number
) {
  const field = categoryPage.priceField(page, bound)
  await field.fill((priceInCents / 100).toFixed(2))
  await field.press('Enter')
  await expect(page).toHaveURL(
    withSearchParam(
      bound === 'min' ? SEARCH_PARAM_PRICE_MIN : SEARCH_PARAM_PRICE_MAX,
      String(priceInCents)
    )
  )
}

/** Checks, retrying, that the list shows products and each one's price lies within `min` and `max` (in minor units). */
export async function expectListedPricesWithin(
  page: Page,
  { min = 0, max = Infinity }: { min?: number; max?: number }
) {
  await expect
    .poll(
      async () => {
        const tiles = await productList.tiles(page).count()
        const prices = await readListedPrices(page)
        return (
          tiles > 0 &&
          prices.length === tiles &&
          prices.every((price) => price >= min && price <= max)
        )
      },
      { message: `one price per listed product, each within ${min}–${max}` }
    )
    .toBe(true)
}

/** The listed products' prices in minor units, in list order: test data, not a check. */
const readListedPrices = (page: Page) =>
  productList
    .prices(page)
    .evaluateAll((elements) =>
      elements.map((element) => Number(element.getAttribute('value')))
    )

/** Checks, retrying, that the list shows products and every one of them strikes through an earlier price. */
export async function expectListedProductsDiscounted(page: Page) {
  await expect
    .poll(
      async () => {
        const tiles = await productList.tiles(page).count()
        const earlier = await layout.main(page).getByRole('deletion').count()
        return tiles > 0 && earlier === tiles
      },
      { message: 'every listed product shows an earlier price' }
    )
    .toBe(true)
}

/** Turns Sale only on in the filter drawer and applies it. */
export async function applySaleOnly(page: Page) {
  await openFilterDrawer(page)
  await categoryPage.saleOnly(page).click()
  await expect(page).toHaveURL(withSearchParam(SEARCH_PARAM_SALE_ONLY, 'true'))
  await expect(categoryPage.saleOnly(page)).toBeChecked()
  await categoryPage.applyFilters(page).click()
  await expect(categoryPage.filterDrawer(page)).toBeHidden()
}

/** Matches a URL whose query has this parameter, whatever its value. */
export const hasSearchParam = (name: string) => (url: URL) =>
  url.searchParams.has(name)

/** Matches a URL whose query has no filter, price range, sale only or page parameter. */
export const withoutFilters = (url: URL) =>
  [
    SEARCH_PARAM_FILTERS,
    SEARCH_PARAM_SALE_ONLY,
    SEARCH_PARAM_PRICE_MIN,
    SEARCH_PARAM_PRICE_MAX,
    SEARCH_PARAM_PAGE,
  ].every((name) => !url.searchParams.has(name))

/** A sort order's label, as the sort menu shows it. */
export const sortLabel = (option: SortOption) =>
  t(`productCollection.sorting.${option}`)

/** Opens the sort menu of a category or the search page. */
export async function openSortMenu(page: Page) {
  await clickUntilVisible(
    categoryPage.sortBy(page),
    categoryPage.sortMenu(page)
  )
}

/** Chooses a sort order and waits until the dropdown shows it; expectSortedByPrice() checks the list follows. */
export async function chooseSort(page: Page, option: SortOption) {
  await openSortMenu(page)
  await categoryPage.sortOption(page, option).click()
  await expect(categoryPage.sortBy(page)).toHaveText(sortLabel(option))
}

/** Checks the listed products' prices, one per tile and at least two, never go down (or up, for `price-desc`). */
export async function expectSortedByPrice(
  page: Page,
  option: typeof SORT_OPTIONS.PRICE_ASC | typeof SORT_OPTIONS.PRICE_DESC
) {
  const direction = option === SORT_OPTIONS.PRICE_ASC ? 1 : -1
  await expect
    .poll(
      async () => {
        const tiles = await productList.tiles(page).count()
        const prices = await productList
          .prices(page)
          .evaluateAll((elements) =>
            elements.map((element) => Number(element.getAttribute('value')))
          )
        return (
          tiles > 1 &&
          prices.length === tiles &&
          prices.every(
            (price, index) =>
              index === 0 || direction * (price - prices[index - 1]) >= 0
          )
        )
      },
      { message: `two or more listed prices in ${option} order, one per tile` }
    )
    .toBe(true)
}

/** Matches a URL whose query has this parameter value. */
export const withSearchParam = (name: string, value: string) => (url: URL) =>
  url.searchParams.get(name) === value

export const productPage = {
  buyBox: (page: Page, locale: Locale = LOCALE) =>
    page.getByRole('complementary').filter({
      has: page.getByRole('button', {
        name: t('product.buyBox.addToBasket', {}, locale),
      }),
    }),
  addToBasket: (page: Page, locale: Locale = LOCALE) =>
    productPage.buyBox(page, locale).getByRole('button', {
      name: t('product.buyBox.addToBasket', {}, locale),
    }),
  heading: (page: Page, name: string, locale: Locale = LOCALE) =>
    productPage
      .buyBox(page, locale)
      .getByRole('heading', { level: 1, name, exact: true }),
  prices: (page: Page, locale: Locale = LOCALE) =>
    pricesIn(productPage.buyBox(page, locale)),
  /** The details section below the gallery: the product's description. */
  details: (page: Page, locale: Locale = LOCALE) =>
    layout.main(page).getByRole('region', {
      name: t('product.details', {}, locale),
      exact: true,
    }),
  /** A gallery image, named by its alt text; the phone carousel's copy is hidden on desktop and the grid's on the phone. */
  image: (page: Page, alt: string) =>
    layout
      .main(page)
      .getByRole('img', { name: alt, exact: true })
      .filter({ visible: true }),
  /** One per option the variants differ by (color, size, …), named by its label. */
  optionGroups: (page: Page) => productPage.buyBox(page).getByRole('group'),
  option: (page: Page, group: string, option: string) =>
    productPage
      .buyBox(page)
      .getByRole('group', { name: group, exact: true })
      .getByRole('button', { name: option, exact: true }),
  /** The buy box's message that the shown variant is out of stock: what Add to cart names as its reason. */
  soldOutMessage: (page: Page) =>
    productPage
      .buyBox(page)
      .getByRole('status')
      .filter({ hasText: t('product.buyBox.variantOutOfStock') }),
  /** The buy box's message that no variant of the product is in stock. */
  productSoldOutMessage: (page: Page) =>
    productPage
      .buyBox(page)
      .getByRole('status')
      .filter({ hasText: t('product.buyBox.productOutOfStock') }),
  // Every integration words its discount badge as the percentage off, e.g. -10%
  discountBadge: (page: Page) => productPage.buyBox(page).getByText(/^-\d+%$/),
  earlierPrice: (page: Page) => productPage.buyBox(page).getByRole('deletion'),
  reducedPrice: (page: Page) => productPage.buyBox(page).getByRole('insertion'),
  lowestPriceOf30Days: (page: Page) =>
    productPage
      .buyBox(page)
      .getByText(startsWith(t('product.buyBox.omnibusPrice'))),
}

/** An amount as the storefront prints it, in cents: USD and EUR show two fraction digits, so the digits alone are the cents. */
const toCents = (amount: string) => Number(amount.replace(/\D/g, ''))

/** The amount of a price element's text, in cents. */
const amountOf = async (price: Locator) =>
  toCents((await price.textContent()) ?? '')

/** A price in minor units as the storefront prints it in `locale` and its store's currency, e.g. 12,34 € in de-DE. */
function formatPrice(priceInCents: number, locale: Locale) {
  const { currency } = LOCALE_CONFIG[locale]
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    priceInCents / 100
  )
}

/** Checks every price inside `prices` reads in `locale` and its store's currency, e.g. 12,34 € in de-DE. */
export async function expectPricesIn(prices: Locator, locale: Locale) {
  const { currency } = LOCALE_CONFIG[locale]
  // Any spaces match: some currencies use non-breaking ones
  const spaced = (text: string) => text.replace(/\s+/g, ' ').trim()
  // Attributes, not a locator check: each price is compared with its own amount
  await expect
    .poll(
      async () => {
        const shown = await prices.evaluateAll((elements) =>
          elements.map((element) => ({
            amount: Number(element.getAttribute('value')),
            text: element.textContent ?? '',
          }))
        )
        if (!shown.length) {
          return ['no prices shown']
        }
        return shown
          .filter(
            ({ amount, text }) =>
              spaced(text) !== spaced(formatPrice(amount, locale))
          )
          .map(({ text }) => text)
      },
      { message: `prices not in ${locale} with ${currency}` }
    )
    .toEqual([])
}

/** Checks `prices` shows one price, of this amount in minor units, in `locale` and its store's currency. */
export async function expectPrice(
  prices: Locator,
  priceInCents: number,
  locale: Locale
) {
  await expect(prices).toHaveCount(1)
  await expect(prices).toHaveAttribute('value', String(priceInCents))
  await expectPricesIn(prices, locale)
}

/** Checks the product page's reduced price is below its earlier, struck-through price. */
export async function expectReducedBelowEarlier(page: Page) {
  await expect(productPage.reducedPrice(page)).toBeVisible()
  await expect(productPage.earlierPrice(page)).toBeVisible()
  await expect
    .poll(
      async () =>
        (await amountOf(productPage.reducedPrice(page))) <
        (await amountOf(productPage.earlierPrice(page))),
      { message: 'reduced price below the earlier one' }
    )
    .toBe(true)
}

/**
 * Picks a variant other than the one the product page shows, through its
 * options, and waits for the page to show it. Returns the new variant's id.
 * Picks an option in stock, or one named out of stock with `stock: 'outOfStock'`.
 */
export async function pickOtherVariant(
  page: Page,
  stock: 'inStock' | 'outOfStock' = 'inStock'
): Promise<string> {
  const shown = new URL(page.url()).searchParams.get('variantId')
  expect(shown, 'the product page shows a variant').toBeTruthy()
  await expect(productPage.optionGroups(page)).not.toHaveCount(0)
  // Test data, not a check: any option that leads to another variant will do.
  // With every option of the shown variant selected, an enabled unselected one does.
  const choices = await productPage.optionGroups(page).evaluateAll((groups) =>
    groups.flatMap((group) => {
      const name =
        document
          .getElementById(group.getAttribute('aria-labelledby') ?? '')
          ?.textContent?.trim() ?? ''
      return Array.from(group.querySelectorAll('button'))
        .filter(
          (button) =>
            !button.disabled && button.getAttribute('aria-pressed') === 'false'
        )
        .map((button) => ({
          group: name,
          option:
            button.getAttribute('aria-label') ??
            button.textContent?.trim() ??
            '',
        }))
    })
  )
  const soldOut = tPattern('product.optionOutOfStock')
  const choice = choices.find(
    ({ option }) => soldOut.test(option) === (stock === 'outOfStock')
  )
  expect(
    choice,
    `an option ${stock === 'outOfStock' ? 'out of stock' : 'in stock'} leading to another variant`
  ).toBeTruthy()
  if (!choice) {
    return ''
  }

  await productPage.option(page, choice.group, choice.option).click()
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('variantId') !== shown
  )
  const picked = new URL(page.url()).searchParams.get('variantId')
  expect(
    picked,
    `${choice.group}: ${choice.option} leads to exactly one variant`
  ).toBeTruthy()
  return picked ?? ''
}

/** Runs `act` and checks the BFF answered the first request it sends (`method` to a route ending in `route`); returns that request. */
async function sendsToBff(
  page: Page,
  method: 'POST' | 'DELETE',
  route: string,
  act: () => Promise<void>
) {
  const sent = page.waitForRequest(
    (request) =>
      request.method() === method &&
      new URL(request.url()).pathname.endsWith(route)
  )
  await act()
  const request = await sent
  expect((await request.response())?.ok(), `${method} ${route} response`).toBe(
    true
  )
  return request
}

/** Runs `act` and checks it sends no request (`method` to a route ending in `route`) within NO_REQUEST_WINDOW_MS. */
export async function sendsNoBffRequest(
  page: Page,
  method: 'POST' | 'PUT' | 'DELETE',
  route: string,
  act: () => Promise<void>
) {
  const sent = page
    .waitForRequest(
      (request) =>
        request.method() === method &&
        new URL(request.url()).pathname.endsWith(route),
      // A fixed wait: no request has no state to wait for; the token read and the write take far less on the stack
      { timeout: NO_REQUEST_WINDOW_MS }
    )
    .then(
      (request) => request.url(),
      () => undefined
    )
  await act()
  expect(await sent, `a ${method} ${route} request`).toBeUndefined()
}

/** How long sendsNoBffRequest() watches for a request that should not come. */
const NO_REQUEST_WINDOW_MS = 1000

/** Adds the shown variant to the cart; with `variantId`, checks the storefront asked the BFF for exactly that variant. */
export async function addToBasket(
  page: Page,
  variantId?: string,
  locale: Locale = LOCALE
) {
  const request = await sendsToBff(page, 'POST', '/cart/items', () =>
    productPage.addToBasket(page, locale).click()
  )
  if (variantId) {
    expect(request.postDataJSON(), 'add-to-cart request').toMatchObject({
      variantId,
      quantity: 1,
    })
  }
}

const cartLineName = tCapture('cart.item.quantityFor', 'name')

/** Lines of a cart shown inside `scope` (the add-to-cart sheet or the cart page), each found by its quantity control. */
export const cartLines = {
  all: (scope: Locator) =>
    scope.getByRole('group', { name: tPattern('cart.item.quantityFor') }),
  product: (scope: Locator, name: string) =>
    scope.getByRole('link', { name, exact: true }),
  quantity: (scope: Locator, name: string, value: number) =>
    scope.getByRole('spinbutton', {
      name: t('common.quantitySwitcher.currentValue', {
        label: t('cart.item.quantityFor', { name }),
        value,
      }),
      exact: true,
    }),
}

/** Checks the cart shown inside `scope` has `count` lines and returns their product names, as the cart shows them. */
async function readCartLineNamesIn(
  scope: Locator,
  count: number
): Promise<string[]> {
  await expect(cartLines.all(scope)).toHaveCount(count)
  // Test data, not a check: line names depend on the integration
  const labels = await cartLines
    .all(scope)
    .evaluateAll((groups) =>
      groups.map((group) => group.getAttribute('aria-label') ?? '')
    )
  const names = labels.map((label) => cartLineName.exec(label)?.[1] ?? '')
  for (const name of names) {
    expect(name, 'cart line product name').toBeTruthy()
  }
  return names
}

/** The product name of the only line of the cart shown inside `scope`. */
export async function readOnlyCartLine(scope: Locator): Promise<string> {
  const [name] = await readCartLineNamesIn(scope, 1)
  return name
}

/** The sheet that opens after adding to the cart, titled with the cart's item count. */
export const addToCartDialog = {
  dialog: (page: Page, count?: number) =>
    page.getByRole('dialog', {
      name:
        count === undefined
          ? tPattern('cart.titleWithCount')
          : t('cart.titleWithCount', { count }),
    }),
  goToCart: (page: Page) =>
    addToCartDialog
      .dialog(page)
      .getByRole('link', { name: t('cart.addToCartModal.goToCart') }),
}

/** The header search: a bar on desktop, an icon button on the phone; both open the same dialog. */
export const searchPopup = {
  opener: (page: Page, locale: Locale = LOCALE) =>
    layout
      .header(page)
      .getByRole('button', {
        name: t('common.searchPlaceholder', {}, locale),
        exact: true,
      })
      .or(
        layout.header(page).getByRole('button', {
          name: t('userMenu.search', {}, locale),
          exact: true,
        })
      ),
  dialog: (page: Page, locale: Locale = LOCALE) =>
    page.getByRole('dialog', {
      name: t('common.searchPlaceholder', {}, locale),
    }),
  input: (page: Page, locale: Locale = LOCALE) =>
    searchPopup.dialog(page, locale).getByRole('textbox', {
      name: t('common.searchPlaceholder', {}, locale),
    }),
  suggestions: (page: Page) =>
    searchPopup
      .dialog(page)
      .getByRole('list', { name: t('common.suggestions') }),
  /** The search-word suggestions, each a button named by its word. */
  words: (page: Page) => searchPopup.suggestions(page).getByRole('button'),
  word: (page: Page, word: string) =>
    searchPopup
      .suggestions(page)
      .getByRole('button', { name: word, exact: true }),
  /** The product suggestions, links to the product pages. */
  products: (page: Page, locale: Locale = LOCALE) =>
    productLinks(searchPopup.dialog(page, locale), locale),
  product: (page: Page, name: string, locale: Locale = LOCALE) =>
    productLink(searchPopup.dialog(page, locale), name, locale),
}

/** Opens the header search. */
export async function openSearch(page: Page, locale: Locale = LOCALE) {
  await searchPopup.opener(page, locale).click()
  await expect(searchPopup.dialog(page, locale)).toBeVisible()
}

/** Types into the open search key by key, as a shopper does. */
export async function typeInSearch(
  page: Page,
  text: string,
  locale: Locale = LOCALE
) {
  await searchPopup.input(page, locale).pressSequentially(text)
}

/** Types a term into the open search and submits it with Enter. */
export async function submitSearch(page: Page, term: string) {
  await searchPopup.input(page).fill(term)
  await searchPopup.input(page).press('Enter')
}

/** Submits a term from the home page's header search and waits for its search page. */
export async function searchFromHome(page: Page, term: string) {
  await openRoute(page, ROUTES.home)
  await openSearch(page)
  await submitSearch(page, term)
  await expect(page).toHaveURL(atPath(ROUTES.search(term)))
}

/** Opens a product suggestion: arrow keys and Enter on desktop, a tap on the phone. */
export async function chooseSearchProduct(
  page: Page,
  name: string,
  isMobile: boolean
) {
  const product = searchPopup.product(page, name)
  if (isMobile) {
    await product.tap()
    return
  }
  const options =
    (await searchPopup.words(page).count()) +
    (await searchPopup.products(page).count())
  const isFocused = () =>
    product.evaluate((element) => element === document.activeElement)
  for (let step = 0; step < options && !(await isFocused()); step++) {
    await page.keyboard.press('ArrowDown')
  }
  await expect(product).toBeFocused()
  await page.keyboard.press('Enter')
}

/** A search-word suggestion of the open search other than the typed text. */
export async function readOtherSearchWord(
  page: Page,
  typed: string
): Promise<string> {
  await expect(searchPopup.words(page)).not.toHaveCount(0)
  // Test data, not a check: the words depend on the catalog
  const words = await searchPopup
    .words(page)
    .evaluateAll((buttons) =>
      buttons.map((button) => button.textContent?.trim() ?? '')
    )
  const word = words.find(
    (candidate) => candidate.toLowerCase() !== typed.toLowerCase()
  )
  expect(
    word,
    `a word other than "${typed}" among ${words.join(', ')}`
  ).toBeTruthy()
  return word ?? ''
}

/** Picks a search-word suggestion and returns the product names the search answers for it. */
export async function pickSearchWord(
  page: Page,
  word: string
): Promise<string[]> {
  const answer = page.waitForResponse(
    (response) => new URL(response.url()).searchParams.get('query') === word
  )
  await searchPopup.word(page, word).click()
  const response = await answer
  expect(response.ok(), `search for "${word}"`).toBe(true)
  const { products } = (await response.json()) as {
    products: { name: string }[]
  }
  return products.map(({ name }) => name)
}

/** Checks `scope` links exactly these products, each as often as `names` holds it. */
async function expectProductLinks(scope: Locator, names: string[]) {
  await expect(productLinks(scope)).toHaveCount(names.length)
  for (const name of new Set(names)) {
    await expect(productLink(scope, name)).toHaveCount(
      names.filter((candidate) => candidate === name).length
    )
  }
}

/** Checks the open search suggests exactly these products. */
export async function expectSearchProducts(page: Page, names: string[]) {
  await expectProductLinks(searchPopup.dialog(page), names)
}

/** The search page's heading: the term and, once the search answered, its result count (any, or `count`). */
const searchHeading = (term: string, count?: number, locale: Locale = LOCALE) =>
  new RegExp(
    `^${escapeRegExp(t('searchResults.titlePrefix', {}, locale))}\\s*“${escapeRegExp(
      term
    )}”\\s*\\((${count ?? '\\d+'}) ${escapeRegExp(t('searchResults.articles', {}, locale))}\\)$`
  )

export const searchPage = {
  heading: (page: Page) => h1(page, startsWith(t('searchResults.titlePrefix'))),
  /** The heading once the search for `term` answered; with `count`, only when it found that many. */
  resultHeading: (
    page: Page,
    term: string,
    count?: number,
    locale: Locale = LOCALE
  ) => h1(page, searchHeading(term, count, locale)),
  emptyTitle: (page: Page, term: string) =>
    layout
      .main(page)
      .getByText(t('searchResults.emptyTitle', { query: term }), {
        exact: true,
      }),
  emptyCta: (page: Page) =>
    layout
      .main(page)
      .getByRole('link', { name: t('searchResults.emptyCta'), exact: true }),
}

export const notFoundPage = {
  heading: (page: Page, locale: Locale = LOCALE) =>
    h1(page, t('notFound.title', {}, locale)),
}

/** What a page shows in place of content it could not load. */
export const errorState = {
  /** The translated message a server-rendered page shows for a failed data request. */
  message: (page: Page) =>
    layout
      .main(page)
      .getByRole('alert')
      .filter({ hasText: tPattern('common.errors.internalServerError') }),
  /** The translated message a server-rendered page shows for a refused data request, which a retry cannot help. */
  refused: (page: Page) =>
    layout
      .main(page)
      .getByRole('alert')
      .filter({ hasText: tPattern('common.errors.loadFailed') }),
  /** The retry the error state offers below its message. */
  retry: (page: Page) =>
    layout.main(page).getByRole('button', { name: tPattern('common.retry') }),
  /** The same retry while its re-render is in progress. */
  retrying: (page: Page) =>
    layout
      .main(page)
      .getByRole('button', { name: tPattern('common.retrying') }),
}

/** Delays `route` by 1 s so the retry's pending state stays visible, presses the error state's retry (again until it takes: a press before hydration does nothing), checks the retry shows it is in progress (labelled as retrying and aria-disabled), waits for `rendered`, checks focus moved to the main content, and checks the page re-rendered in place: a mark set on the document beforehand survives, which a full reload would clear. */
export async function retryWithoutReload(
  page: Page,
  faults: FaultProxy,
  route: string,
  rendered: Locator
) {
  await faults.delay(route, 1000)
  await page.evaluate(() => {
    document.documentElement.dataset.beforeRetry = 'kept'
  })
  await clickUntilVisible(errorState.retry(page), errorState.retrying(page))
  await expect(errorState.retrying(page)).toHaveAttribute(
    'aria-disabled',
    'true'
  )
  await expect(rendered).not.toHaveCount(0)
  await expect(layout.main(page)).toBeFocused()
  await expect(page.locator('html')).toHaveAttribute(
    'data-before-retry',
    'kept'
  )
}

/** Checks the rendered page names no technical detail of a failure: the HTTP status, a BFF route, the error's body or a correlation id. */
export async function expectNoTechnicalDetail(page: Page, status?: number) {
  const details = [
    // The storefront's own error text reads "500 … (BFF POST /order, correlationId: …)"
    /\bBFF\b|\/bff\b/,
    /correlation/i,
    INJECTED_FAULT_MESSAGE,
    /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i,
    // The status alone: not part of a price, an amount or another number
    ...(status
      ? [new RegExp(`(?<![\\d.,$€£]\\s?)${status}(?![\\d,]|\\.\\d|\\s?[$€£%])`)]
      : []),
  ]
  for (const detail of details) {
    // Rendered text only: the page's scripts carry ids and routes no shopper sees
    await expect(page.locator('body')).not.toContainText(detail, {
      useInnerText: true,
    })
  }
}

/** Texts of the page's level-1 headings, to recognise the page again later. */
export async function readPageHeadings(page: Page): Promise<string[]> {
  await expect(layout.pageHeadings(page)).not.toHaveCount(0)
  // Test data, not a check: the home headings come from the CMS
  return layout.pageHeadings(page).allTextContents()
}

/** Checks `heading` is the page's only level-1 heading and holds the focus. */
export async function expectOnlyPageHeadingFocused(
  page: Page,
  heading: Locator
) {
  await expect(layout.pageHeadings(page)).toHaveCount(1)
  await expect(heading).toBeFocused()
}

/** Checks the shopper is on the home page, not a not-found page; with `headings`, showing exactly these. */
export async function expectHomePage(page: Page, headings?: string[]) {
  await expect(page).toHaveURL(atPath(ROUTES.home))
  if (headings) {
    await expect(layout.pageHeadings(page)).toHaveText(headings)
  } else {
    await expect(layout.pageHeadings(page)).not.toHaveCount(0)
  }
  await expect(notFoundPage.heading(page)).toBeHidden()
}

/** Checks the shopper is on the product page a product link led to. */
export async function expectProductPage(page: Page, href: string) {
  await expect(page).toHaveURL(atPath(href))
  await expect(productPage.addToBasket(page)).toBeVisible()
}

/** Reads the result count from the search page's heading. */
export async function readSearchResultCount(
  page: Page,
  term: string
): Promise<number> {
  return Number(
    await readMatch(
      searchPage.resultHeading(page, term),
      searchHeading(term),
      'search result count'
    )
  )
}

/** What the search page for `term` found: its result count and the product names of its first page. */
export interface SearchResults {
  count: number
  names: string[]
}

/** Reads the open search page's result count and first-page product names: test data, not a check. */
export async function readSearchResults(
  page: Page,
  term: string
): Promise<SearchResults> {
  const count = await readSearchResultCount(page, term)
  await expect(productList.tiles(page)).toHaveCount(
    Math.min(count, ITEMS_PER_PAGE)
  )
  return { count, names: await readProductNames(productList.tiles(page)) }
}

/** Checks every product name holds `term` and none holds `synonym` (any case), so only a product's search keywords can match the synonym. */
export function expectNamesHoldTermNotSynonym(
  names: string[],
  term: string,
  synonym: string
) {
  const holds = (name: string, text: string) =>
    name.toLowerCase().includes(text.toLowerCase())
  expect(
    names.filter((name) => !holds(name, term)),
    `products whose name lacks "${term}"`
  ).toEqual([])
  expect(
    names.filter((name) => holds(name, synonym)),
    `products whose name holds "${synonym}"`
  ).toEqual([])
}

/** Checks the search page for `term` found `count` results and shows exactly these products on its first page. */
export async function expectSearchResults(
  page: Page,
  term: string,
  { count, names }: SearchResults
) {
  await expect(searchPage.resultHeading(page, term, count)).toBeVisible()
  await expectProductLinks(layout.main(page), names)
}

export const cartPage = {
  heading: (page: Page, count: number, locale: Locale = LOCALE) =>
    h1(page, t('cart.titleWithCount', { count }, locale)),
  /** The empty cart's message; a shop without sign-in leaves out the sentence about signing in. */
  emptyMessage: (page: Page, locale: Locale = LOCALE) =>
    layout
      .main(page)
      .getByText(
        t(SIGNS_IN ? 'cart.empty.message' : 'cart.empty.title', {}, locale),
        { exact: true }
      ),
  /** The empty cart's way to sign in, offered to a guest. */
  signIn: (page: Page) =>
    layout
      .main(page)
      .getByRole('link', { name: t('cart.empty.signIn'), exact: true }),
  /** The message the cart shows when it could not be loaded. */
  loadError: (page: Page) => page.getByText(t('cart.errors.fetchCart')),
  /** The empty cart's way back to the home page. */
  continueShopping: (page: Page) =>
    layout.main(page).getByRole('link', {
      name: t('cart.empty.continueShopping'),
      exact: true,
    }),
  checkout: (page: Page) =>
    layout
      .main(page)
      .getByRole('link', { name: t('cart.checkout'), exact: true }),
  /** The cart lines, one quantity switcher each, named after the product. */
  lines: (page: Page) => cartLines.all(layout.main(page)),
  line: (page: Page, name: string) =>
    layout.main(page).getByRole('group', {
      name: t('cart.item.quantityFor', { name }),
      exact: true,
    }),
  lineQuantity: (page: Page, name: string) =>
    cartPage.line(page, name).getByRole('spinbutton'),
  /** The switcher's plus button, named after the quantity it sets. */
  increaseLineQuantity: (page: Page, name: string, to: number) =>
    cartPage.line(page, name).getByRole('button', {
      name: t('common.quantitySwitcher.increaseTo', {
        label: t('cart.item.quantityFor', { name }),
        value: to,
      }),
      exact: true,
    }),
  /** The switcher's minus button at quantity 1: it removes the line, once confirmed. */
  removeLine: (page: Page, name: string) =>
    cartPage.line(page, name).getByRole('button', {
      name: t('cart.item.removeNamed', { name }),
      exact: true,
    }),
  removeLineDialog: (page: Page, name: string) =>
    page.getByRole('alertdialog', {
      name: t('cart.item.removeConfirmation.message', { name }),
    }),
  confirmRemoveLine: (page: Page, name: string) =>
    cartPage.removeLineDialog(page, name).getByRole('button', {
      name: t('cart.item.removeConfirmation.confirm'),
      exact: true,
    }),
  prices: (page: Page) => pricesIn(layout.main(page)),
  /** A line's unit price of this amount in minor units, as the line states it in `locale`. */
  unitPrice: (page: Page, priceInCents: number, locale: Locale = LOCALE) =>
    layout
      .main(page)
      .getByText(
        `${t('cart.item.unitPrice', {}, locale)}: ${formatPrice(priceInCents, locale)} ${t('cart.item.perUnit', {}, locale)}`,
        { exact: true }
      ),
}

/** Opens the cart, checks it has `count` lines and returns their product names, as the cart shows them. */
export async function readCartLineNames(
  page: Page,
  count: number
): Promise<string[]> {
  await openRoute(page, ROUTES.cart)
  return readCartLineNamesIn(layout.main(page), count)
}

/** Opens the cart and checks it holds exactly these products, one line of one piece each. */
export async function expectCartLines(page: Page, names: string[]) {
  await openRoute(page, ROUTES.cart)
  await expect(cartPage.heading(page, names.length)).toBeVisible()
  await expect(cartPage.lines(page)).toHaveCount(names.length)
  for (const name of names) {
    await expect(cartPage.line(page, name)).toHaveCount(1)
    await expect(cartPage.lineQuantity(page, name)).toHaveValue('1')
  }
}

/** An amount as a price summary prints it: digits, no letters, any currency sign. */
const SUMMARY_AMOUNT = '[^\\p{L}]*\\d[^\\p{L}]*'

/** Text of a price summary row: its label, then an amount (captured). */
const summaryRowText = (labelKey: string) =>
  new RegExp(`^${escapeRegExp(t(labelKey))}\\s*(${SUMMARY_AMOUNT})$`, 'u')

/** Text of the shipping row with a shipping discount: the label, the named full price, then the named reduced one. */
const discountedShippingRowText = () =>
  new RegExp(
    `^${escapeRegExp(t('cart.summary.shipping'))}\\s*${escapeRegExp(t('common.originalPrice'))}\\s*${SUMMARY_AMOUNT}\\s*${escapeRegExp(t('common.reducedPrice'))}\\s*${SUMMARY_AMOUNT}$`,
    'u'
  )

/** A row of the price summary inside `scope` by its label key, e.g. `cart.summary.discount`. */
export const summaryRow = (scope: Locator, labelKey: string) =>
  scope.getByText(summaryRowText(labelKey))

/** Pattern source of a price as the storefront prints it; without an amount, any amount (captured). */
const amountPattern = (amount?: string) =>
  // Any spaces match: some currencies use non-breaking ones
  amount ? escapeRegExp(amount).replace(/\s+/g, '\\s+') : '(.+?)'

/** Text of a price summary's total row; without an amount, any amount (captured). */
const totalRowText = (amount?: string) =>
  new RegExp(
    `^${escapeRegExp(t('cart.summary.total'))}\\s*\\(${escapeRegExp(
      t('cart.summary.taxNote')
    )}\\)\\s*${amountPattern(amount)}\\s*$`
  )

/** The total row of the price summary inside `scope`. */
export const summaryTotal = (scope: Locator, amount?: string) =>
  scope.getByText(totalRowText(amount))

/** Reads the total of the price summary inside `scope`, to compare it with another summary's. */
export const readTotal = (scope: Locator) =>
  readMatch(summaryTotal(scope), totalRowText(), 'summary total')

/** Amounts of a price summary, in cents; a discount without its row is 0. */
export interface SummaryAmounts {
  subtotal: number
  discount: number
  orderDiscount: number
  total: number
}

/** Reads the amount of the price summary row `labelKey` inside `scope`, in cents. */
export const readSummaryRow = async (scope: Locator, labelKey: string) =>
  toCents(
    await readMatch(
      summaryRow(scope, labelKey),
      summaryRowText(labelKey),
      labelKey
    )
  )

/** Reads the subtotal, discount and order discount (0 without their rows) and total of the price summary inside `scope`. */
export async function readSummaryAmounts(
  scope: Locator
): Promise<SummaryAmounts> {
  const optionalRowAmount = async (labelKey: string) =>
    (await summaryRow(scope, labelKey).count()) > 0
      ? readSummaryRow(scope, labelKey)
      : 0
  return {
    subtotal: await readSummaryRow(scope, 'cart.summary.subtotal'),
    discount: await optionalRowAmount('cart.summary.discount'),
    orderDiscount: await optionalRowAmount('cart.summary.orderDiscount'),
    total: toCents(await readTotal(scope)),
  }
}

/** Checks, retrying, that the price summary inside `scope` shows these amounts. */
export async function expectSummaryAmounts(
  scope: Locator,
  amounts: SummaryAmounts
) {
  await expect
    .poll(() => readSummaryAmounts(scope), { message: 'price summary amounts' })
    .toEqual(amounts)
}

/** The promo code field in the cart summary: an accordion, open while a code is applied. */
export const promoCodeSection = {
  opener: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('cart.summary.promoCode'),
      exact: true,
    }),
  section: (page: Page) =>
    layout.main(page).getByRole('region', {
      name: t('cart.summary.promoCode'),
      exact: true,
    }),
  input: (page: Page) =>
    promoCodeSection.section(page).getByRole('textbox', {
      name: t('cart.promoCode.label'),
      exact: true,
    }),
  apply: (page: Page) =>
    promoCodeSection.section(page).getByRole('button', {
      name: t('cart.promoCode.apply'),
      exact: true,
    }),
  applied: (page: Page, code: string) =>
    promoCodeSection
      .section(page)
      .getByText(t('cart.promoCode.applied', { code }), { exact: true }),
  remove: (page: Page, code: string) =>
    promoCodeSection.section(page).getByRole('button', {
      name: t('cart.promoCode.removeAriaLabel', { code }),
      exact: true,
    }),
  /** The announced success line; empty until a code is applied or removed. */
  status: (page: Page) => promoCodeSection.section(page).getByRole('status'),
  /** The announced error line; empty until a code is refused. */
  error: (page: Page) => promoCodeSection.section(page).getByRole('alert'),
}

/** Removes the line through its confirmation. */
export async function removeCartLine(page: Page, name: string) {
  await cartPage.removeLine(page, name).click()
  await cartPage.confirmRemoveLine(page, name).click()
}

/** On a cart without a code (the field starts closed): opens it and applies `code`; the outcome is left to the test. */
export async function applyPromoCode(page: Page, code: string) {
  await promoCodeSection.opener(page).click()
  await promoCodeSection.input(page).fill(code)
  await promoCodeSection.apply(page).click()
}

/** The wishlist: a product card per item, titled with the item count. */
export const wishlistPage = {
  heading: (page: Page, count?: number) =>
    h1(
      page,
      count === undefined
        ? startsWith(t('wishlist.title'))
        : `${t('wishlist.title')} (${count} ${t(count === 1 ? 'wishlist.item' : 'wishlist.items')})`
    ),
  items: (page: Page) => layout.main(page).getByRole('article'),
  item: (page: Page, name: string) =>
    productCards.card(layout.main(page), name),
}

/** Checks the empty cart offers no sign-in, once it knows who the shopper is (it decides only then). */
export async function expectEmptyCartOffersNoSignIn(page: Page) {
  await waitForBffQuery(page, '/customer/me')
  await expect(cartPage.signIn(page)).toHaveCount(0)
}

/**
 * Waits until React runs on the page and has asked the BFF for `route` (the
 * end of its path): the wishlist hearts and badge ask for `/wishlist` once they
 * mount, the empty cart for `/customer/me`.
 */
async function waitForBffQuery(page: Page, route: string) {
  await expect
    .poll(
      () =>
        page.evaluate(
          (route) =>
            performance
              .getEntriesByType('resource')
              .some(({ name }) => new URL(name).pathname.endsWith(route)),
          route
        ),
      { message: `the page's ${route} query` }
    )
    .toBe(true)
}

/** Taps the heart of a product the page lists and waits until the wishlist holds it. */
export async function saveToWishlist(page: Page, name: string) {
  const heart = productCards.wishlistToggle(layout.main(page), name)
  await expect(heart).toHaveAttribute('aria-pressed', 'false')
  // The heart is server-rendered: a tap before React runs is lost, one after it is handled or replayed
  await waitForBffQuery(page, '/wishlist')
  await sendsToBff(page, 'POST', '/wishlist/items', () => heart.click())
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
}

/** Opens the wishlist, checks it has `count` items and returns their product names, as the wishlist shows them. */
export async function readWishlistNames(
  page: Page,
  count: number
): Promise<string[]> {
  await openRoute(page, ROUTES.wishlist)
  await expect(wishlistPage.heading(page, count)).toBeVisible()
  await expect(wishlistPage.items(page)).toHaveCount(count)
  // Test data, not a check: item names depend on the integration
  const names = await readProductNames(productLinks(layout.main(page)))
  for (const name of names) {
    expect(name, 'wishlist item product name').toBeTruthy()
  }
  return names
}

/** Opens the wishlist and checks it holds exactly these products. */
export async function expectWishlist(page: Page, names: string[]) {
  await openRoute(page, ROUTES.wishlist)
  await expect(wishlistPage.heading(page, names.length)).toBeVisible()
  await expect(wishlistPage.items(page)).toHaveCount(names.length)
  for (const name of names) {
    await expect(wishlistPage.item(page, name)).toHaveCount(1)
  }
}

/** Takes a product off the open wishlist with its heart and waits for its card to go. */
export async function removeFromWishlist(page: Page, name: string) {
  const heart = productCards.wishlistToggle(layout.main(page), name)
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
  await sendsToBff(page, 'DELETE', '/wishlist/items', () => heart.click())
  await expect(wishlistPage.item(page, name)).toHaveCount(0)
}

/** Adds a product of the open wishlist to the cart from its card. */
export async function addWishlistItemToCart(page: Page, name: string) {
  await sendsToBff(page, 'POST', '/cart/items', () =>
    productCards.addToBasket(layout.main(page), name).click()
  )
}

export const authPages = {
  signInButton: (page: Page) =>
    page.getByRole('button', {
      name: t('account.signIn.signInButton'),
      exact: true,
    }),
  signUpButton: (page: Page) =>
    page.getByRole('button', { name: t('account.signUp.submitButton') }),
  sendResetLinkButton: (page: Page) =>
    page.getByRole('button', {
      name: t('account.forgotPassword.submitButton'),
    }),
  /** A field of a sign-in, sign-up or password form by its label key; password fields have no textbox role. */
  field: (page: Page, labelKey: string) =>
    layout.main(page).getByLabel(fieldName(labelKey)),
  /** The sign-up terms checkbox, named by the sentence linking terms and privacy policy. */
  acceptTerms: (page: Page) =>
    layout.main(page).getByRole('checkbox', {
      name: startsWith(t('account.signUp.termsTextPrefix').trim()),
    }),
  /** Stands in for the confirmation e-mail's link until an e-mail service is set up. */
  confirmEmail: (page: Page) =>
    layout.main(page).getByRole('link', {
      name: t('account.registrationSuccess.confirmButton'),
      exact: true,
    }),
  emailVerified: (page: Page) =>
    layout.main(page).getByText(t('account.signIn.emailVerified')),
  /** What sign-in says after a password reset. */
  passwordReset: (page: Page) =>
    layout.main(page).getByText(t('account.signIn.passwordReset')),
  /** What a sign-in, sign-up or password form says when the BFF serves no sign-in: a page opened before the shop dropped it. */
  accountsUnavailable: (
    page: Page,
    form:
      | 'signIn'
      | 'signUp'
      | 'registrationSuccess'
      | 'forgotPassword'
      | 'resetPassword'
  ) =>
    layout
      .main(page)
      .getByText(t(`account.${form}.errors.accountsUnavailable`), {
        exact: true,
      }),
  resetPasswordButton: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.resetPassword.submitButton'),
      exact: true,
    }),
}

/** Fills and sends the sign-up form, terms accepted. */
export async function sendSignUpForm(page: Page, account: Account) {
  const fields = {
    firstNameLabel: account.firstName,
    lastNameLabel: account.lastName,
    emailLabel: account.email,
    passwordLabel: account.password,
    confirmPasswordLabel: account.password,
  }
  for (const [key, value] of Object.entries(fields)) {
    await authPages.field(page, `account.signUp.${key}`).fill(value)
  }
  await authPages.acceptTerms(page).check()
  await authPages.signUpButton(page).click()
}

/** Fills and sends the sign-up form and waits for the page asking to confirm the e-mail. */
export async function register(page: Page, account: Account) {
  await sendSignUpForm(page, account)
  await authPages.confirmEmail(page).waitFor()
}

/** Fills and sends the sign-up form, then follows the e-mail confirmation to sign-in. */
export async function registerAndConfirm(page: Page, account: Account) {
  await register(page, account)
  await authPages.confirmEmail(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.signIn))
  await expect(authPages.emailVerified(page)).toBeVisible()
}

/** Fills and sends the sign-in form with an e-mail and a password. */
export async function sendSignInForm(
  page: Page,
  { email, password }: Pick<Account, 'email' | 'password'>
) {
  await authPages.field(page, 'account.signIn.emailLabel').fill(email)
  await authPages.field(page, 'account.signIn.passwordLabel').fill(password)
  await authPages.signInButton(page).click()
}

/** Fills and sends the sign-in form and waits for the account overview it leads to. */
export async function signInAs(page: Page, account: Account) {
  await sendSignInForm(page, account)
  await expect(page).toHaveURL(atPath(ROUTES.account))
  await expect(accountPages.overviewHeading(page)).toBeVisible()
}

/** Signs out from the account overview and waits for the sign-in page it leads to. */
export async function signOut(page: Page) {
  await openRoute(page, ROUTES.account)
  await accountPages.logout(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.signIn))
  await expect(authPages.signInButton(page)).toBeVisible()
}

/** Opens a signed-in route and checks it sends a guest to sign-in without showing the account. */
export async function expectSignInRequired(
  page: Page,
  path: string,
  account: Account
) {
  await openRoute(page, path)
  await expect(page).toHaveURL(atPath(ROUTES.signIn))
  await expect(authPages.signInButton(page)).toBeVisible()
  await expect(accountPages.overviewHeading(page)).toBeHidden()
  await expect(accountPages.ordersHeading(page)).toBeHidden()
  await expect(page.getByText(account.email)).toHaveCount(0)
}

/** Opens the forgot-password page and sends its form for `email`. */
export async function sendForgotPasswordForm(page: Page, email: string) {
  await openRoute(page, ROUTES.forgotPassword)
  await authPages.field(page, 'account.forgotPassword.emailLabel').fill(email)
  await authPages.sendResetLinkButton(page).click()
}

/** Sends the forgot-password form for `email` and waits for the page saying a link is on its way, with no query that could differ per address. */
export async function requestPasswordReset(page: Page, email: string) {
  await sendForgotPasswordForm(page, email)
  await expect(page).toHaveURL(
    atPath(ROUTES.forgotPasswordSuccess, { query: false })
  )
}

/** Checks the forgot-password success page: the same words whether or not the address has an account. */
export async function expectResetLinkMessage(page: Page) {
  await expect(authSubpages.forgotPasswordSuccess(page)).toBeVisible()
  await expect(
    authSubpages.forgotPasswordSuccessDescription(page)
  ).toBeVisible()
}

/** Opens a password reset link and sends its form with `password`. */
export async function sendResetPasswordForm(
  page: Page,
  token: string,
  password: string
) {
  await openRoute(page, ROUTES.resetPasswordLink(token))
  for (const key of ['newPasswordLabel', 'confirmPasswordLabel']) {
    await authPages.field(page, `account.resetPassword.${key}`).fill(password)
  }
  await authPages.resetPasswordButton(page).click()
}

/** Opens a password reset link, sets `password` and waits for sign-in to confirm the reset. */
export async function resetPasswordThroughLink(
  page: Page,
  token: string,
  password: string
) {
  await sendResetPasswordForm(page, token, password)
  await expect(page).toHaveURL(atPath(ROUTES.signIn))
  await expect(authPages.passwordReset(page)).toBeVisible()
}

export const accountPages = {
  overviewHeading: (page: Page) =>
    h1(page, tPattern('account.myAccount.overviewWelcomeMessage')),
  ordersHeading: (page: Page) => h1(page, t('account.myAccount.ordersLabel')),
  /** What the toast after a sign-out says when the BFF serves no sign-in. */
  accountsUnavailable: (page: Page) =>
    page.getByText(t('account.myAccount.accountsUnavailable'), {
      exact: true,
    }),
  logout: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.myAccount.logout'),
      exact: true,
    }),
  myDataHeading: (page: Page) => h1(page, t('account.myAccount.myDataLabel')),
  /** The submit button of My Data's password section. */
  changePassword: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.myAccount.changePassword.submitButtonLabel'),
      exact: true,
    }),
  /** A section's link in My Data's navigation, which is named after the page's heading. */
  myDataSection: (page: Page, section: MyDataSection) =>
    page
      .getByRole('navigation', {
        name: t('account.myAccount.myDataLabel'),
        exact: true,
      })
      .getByRole('link', {
        name: t(`account.myAccount.${section}`),
        exact: true,
      }),
  /** My Data's level-1 and level-2 headings, in page order. */
  myDataOutline: (page: Page) =>
    layout
      .main(page)
      .getByRole('heading', { level: 1 })
      .or(layout.main(page).getByRole('heading', { level: 2 })),
}

/** My Data's sections, by their label key: the route each one opens and a control only its content shows. */
const MY_DATA_SECTIONS = {
  personalDataLabel: {
    route: ROUTES.accountMyData,
    content: (page: Page) => contactData.edit(page),
  },
  addressesLabel: {
    route: ROUTES.accountAddresses,
    content: (page: Page) => addressBook.add(page),
  },
  changePasswordLabel: {
    route: ROUTES.accountChangePassword,
    content: (page: Page) => accountPages.changePassword(page),
  },
}

type MyDataSection = keyof typeof MY_DATA_SECTIONS

/** Opens a My Data section from My Data's navigation and waits for its route. */
export async function openMyDataSection(page: Page, section: MyDataSection) {
  await accountPages.myDataSection(page, section).click()
  await expect(page).toHaveURL(atPath(MY_DATA_SECTIONS[section].route))
}

/** Checks My Data shows `section`: its content and title, its link alone marked as the current page, and the outline "My Data" then the section's heading. */
export async function expectMyDataSection(page: Page, section: MyDataSection) {
  const label = t(`account.myAccount.${section}`)
  await expect(MY_DATA_SECTIONS[section].content(page)).toBeVisible()
  await expect(page).toHaveTitle(pageTitle(label))
  for (const key of Object.keys(MY_DATA_SECTIONS) as MyDataSection[]) {
    const link = accountPages.myDataSection(page, key)
    if (key === section) {
      await expect(link).toHaveAttribute('aria-current', 'page')
    } else {
      await expect(link).not.toHaveAttribute('aria-current')
    }
  }
  await expect(accountPages.myDataOutline(page)).toHaveText([
    t('account.myAccount.myDataLabel'),
    label,
  ])
}

/** My Data's contact data: a card listing the customer's details, edited in a sheet. */
export const contactData = {
  edit: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.myAccount.customerData.edit'),
      exact: true,
    }),
  sheet: (page: Page) =>
    page.getByRole('dialog', {
      name: t('account.myAccount.customerData.title'),
      exact: true,
    }),
  /** A field of the sheet by its key under `account.myAccount.customerData`, such as firstName. */
  field: (page: Page, key: string) =>
    contactData.sheet(page).getByRole('textbox', {
      name: fieldName(`account.myAccount.customerData.${key}`),
    }),
  save: (page: Page) =>
    contactData.sheet(page).getByRole('button', {
      name: t('account.myAccount.save'),
      exact: true,
    }),
  close: (page: Page) =>
    contactData.sheet(page).getByRole('button', {
      name: t('common.close'),
      exact: true,
    }),
  /** A value the card lists, such as the first name. */
  value: (page: Page, value: string) =>
    layout
      .main(page)
      .getByRole('definition')
      .filter({ hasText: new RegExp(`^${escapeRegExp(value)}$`) }),
}

/** Changes the customer's first and last name in the contact data sheet and waits for the card to show them. */
export async function changeName(
  page: Page,
  name: { firstName: string; lastName: string }
) {
  await contactData.edit(page).click()
  await contactData.field(page, 'firstName').fill(name.firstName)
  await contactData.field(page, 'lastName').fill(name.lastName)
  await contactData.save(page).click()
  await expect(contactData.sheet(page)).toBeHidden()
  await expectName(page, name)
}

/** Checks the contact data card shows this first and last name. */
export async function expectName(
  page: Page,
  name: { firstName: string; lastName: string }
) {
  await expect(contactData.value(page, name.firstName)).toBeVisible()
  await expect(contactData.value(page, name.lastName)).toBeVisible()
}

/** The name a saved address's card and buttons go by: its name and street lines. */
const savedAddressName = (address: Address) =>
  addressLines(address).slice(0, 2).join(', ')

/** A saved address's edit button inside `scope`; the page itself when it serves as a card's `has` filter. */
const savedAddressEdit = (scope: Page | Locator, address: Address) =>
  scope.getByRole('button', {
    name: t('account.myAccount.addresses.editAriaLabel', {
      address: savedAddressName(address),
    }),
    exact: true,
  })

type DefaultKind = 'Shipping' | 'Billing'

/** My Data's address book: a card per saved address, added and edited in a sheet. */
export const addressBook = {
  add: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.myAccount.addresses.addAddress'),
      exact: true,
    }),
  noAddresses: (page: Page) =>
    layout.main(page).getByText(t('account.myAccount.addresses.noAddresses'), {
      exact: true,
    }),
  /** The sheet that adds an address, or edits one. */
  sheet: (page: Page, mode: 'add' | 'edit') =>
    page.getByRole('dialog', {
      name: t(
        mode === 'add'
          ? 'account.myAccount.addresses.addAddress'
          : 'account.myAccount.addresses.edit'
      ),
      exact: true,
    }),
  save: (sheet: Locator) =>
    sheet.getByRole('button', {
      name: t('account.myAccount.save'),
      exact: true,
    }),
  /** Every saved address's card. */
  cards: (page: Page) =>
    layout
      .main(page)
      .getByRole('group')
      .filter({
        has: page.getByRole('button', {
          name: tPattern('account.myAccount.addresses.editAriaLabel'),
        }),
      }),
  /** A saved address's card, found by its edit button. */
  card: (page: Page, address: Address) =>
    layout
      .main(page)
      .getByRole('group')
      .filter({ has: savedAddressEdit(page, address) }),
  edit: (page: Page, address: Address) =>
    savedAddressEdit(layout.main(page), address),
  delete: (page: Page, address: Address) =>
    layout.main(page).getByRole('button', {
      name: t('account.myAccount.addresses.deleteAriaLabel', {
        address: savedAddressName(address),
      }),
      exact: true,
    }),
  /** The modal that asks to confirm a saved address's delete, named after the address. */
  removal: (page: Page, address: Address) =>
    page.getByRole('alertdialog', {
      name: t('account.myAccount.addresses.deleteConfirmation', {
        addressLabel: savedAddressName(address),
      }),
      exact: true,
    }),
  confirmDelete: (page: Page, address: Address) =>
    addressBook.removal(page, address).getByRole('button', {
      name: t('account.myAccount.addresses.delete'),
      exact: true,
    }),
  cancelDelete: (page: Page, address: Address) =>
    addressBook.removal(page, address).getByRole('button', {
      name: t('account.myAccount.cancel'),
      exact: true,
    }),
  /** The card's button that makes the address the default one of this kind. */
  setDefault: (page: Page, address: Address, kind: DefaultKind) =>
    addressBook.card(page, address).getByRole('button', {
      name: t(`account.myAccount.addresses.setDefault${kind}`),
      exact: true,
    }),
  /** The card's badge saying the address is the default one of this kind. */
  isDefault: (page: Page, address: Address, kind: DefaultKind) =>
    addressBook.card(page, address).getByRole('button', {
      name: t(`account.myAccount.addresses.default${kind}`),
      exact: true,
    }),
}

/** Adds the test-data address with `email` through the add sheet and waits for its card. */
export async function addSavedAddress(page: Page, email: string) {
  await addressBook.add(page).click()
  const sheet = addressBook.sheet(page, 'add')
  await fillAddressForm(sheet, email)
  await addressBook.save(sheet).click()
  await expect(sheet).toBeHidden()
  await expect(addressBook.card(page, TEST_DATA.address)).toBeVisible()
}

/** Changes a saved address into `edited` through its edit sheet and waits for the card to show it. */
export async function editSavedAddress(
  page: Page,
  address: Address,
  edited: Address
) {
  await addressBook.edit(page, address).click()
  const sheet = addressBook.sheet(page, 'edit')
  const { countryCode, ...fields } = edited
  expect(countryCode, 'the edit keeps the country').toBe(address.countryCode)
  await fillAddressFields(sheet, fields)
  await addressBook.save(sheet).click()
  await expect(sheet).toBeHidden()
  await expect(addressBook.card(page, edited)).toBeVisible()
}

/** Makes a saved address the default shipping and billing address from its card, both clicks without waiting. */
export async function makeDefaultAddress(page: Page, address: Address) {
  // A quick second click sends its update before the first is answered
  for (const kind of ['Shipping', 'Billing'] as const) {
    await addressBook.setDefault(page, address, kind).click()
  }
  await expectDefaultAddress(page, address)
}

/** Checks a saved address's card says it is the default shipping and billing address. */
export async function expectDefaultAddress(page: Page, address: Address) {
  for (const kind of ['Shipping', 'Billing'] as const) {
    await expect(addressBook.isDefault(page, address, kind)).toBeVisible()
  }
}

/** Deletes a saved address from its card, confirming the delete, and waits for the card to go. */
export async function deleteSavedAddress(page: Page, address: Address) {
  await addressBook.delete(page, address).click()
  await addressBook.confirmDelete(page, address).click()
  await expect(addressBook.card(page, address)).toHaveCount(0)
}

/** Changes the password on My Data's password section; the storefront then signs the customer out to sign-in. */
export async function changePassword(
  page: Page,
  currentPassword: string,
  newPassword: string
) {
  const fields = {
    currentPassword,
    newPassword,
    confirmNewPassword: newPassword,
  }
  for (const [key, value] of Object.entries(fields)) {
    await authPages
      .field(page, `account.myAccount.changePassword.${key}`)
      .fill(value)
  }
  await accountPages.changePassword(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.signIn))
  await expect(authPages.signInButton(page)).toBeVisible()
}

export const checkoutPages = {
  /** A step's region, named after the step: the active one or one done above it. */
  step: (page: Page, step: CheckoutStep) =>
    page.getByRole('region', {
      name: t(`checkout.steps.${step}.title`),
      exact: true,
    }),
  /** The step being filled in; each step has one region, so `step()` finds it. */
  activeStep: (page: Page, step: CheckoutStep) =>
    checkoutPages.step(page, step),
  paymentReturnHeading: (page: Page) =>
    h1(page, t('checkout.paymentProcessing')),
  /** The payment return's message while it waits for the BFF's answer. */
  paymentProcessing: (page: Page) =>
    page.getByRole('status').filter({ hasText: t('checkout.processingOrder') }),
  paymentPending: (page: Page) =>
    page.getByRole('status').filter({ hasText: t('checkout.paymentPending') }),
  orderAsGuest: (page: Page) =>
    page.getByRole('button', { name: t('checkout.guest.button') }),
  /** A step's button that moves on to the next step. */
  continueTo: (page: Page, step: CheckoutStep, next: CheckoutStep) =>
    checkoutPages.activeStep(page, step).getByRole('button', {
      name: t('checkout.steps.continueTo', {
        step: t(`checkout.steps.${next}.title`),
      }),
    }),
  /** The test-data address in the signed-in customer's address book, a radio named by its lines (the country follows). */
  savedAddress: (page: Page, step: CheckoutStep) =>
    checkoutPages.activeStep(page, step).getByRole('radio', {
      name: new RegExp(
        `^${ADDRESS_LINES.map(escapeRegExp).join('\\s+')}(\\s|$)`
      ),
    }),
  sameAsBilling: (page: Page) =>
    checkoutPages
      .activeStep(page, 'shipping')
      .getByRole('checkbox', { name: t('checkout.shipping.sameAsBilling') }),
  /** A delivery method by the label it starts with; its price and delivery time follow. */
  deliveryMethod: (page: Page, option: string) =>
    checkoutPages
      .activeStep(page, 'deliveryMethod')
      .getByRole('radiogroup', {
        name: t('checkout.deliveryMethod.title'),
        exact: true,
      })
      .getByRole('radio', { name: new RegExp(`^${escapeRegExp(option)}`) }),
  /** A payment method by the label the payment service gives it (test data). */
  paymentMethod: (page: Page, label: string) =>
    checkoutPages
      .activeStep(page, 'payment')
      .getByRole('radio', { name: label, exact: true }),
  acceptTerms: (page: Page) =>
    checkoutPages.activeStep(page, 'review').getByRole('checkbox', {
      name: t('checkout.steps.review.acceptTerms'),
    }),
  buyNow: (page: Page) =>
    checkoutPages
      .activeStep(page, 'review')
      .getByRole('button', { name: t('checkout.steps.review.buyNow') }),
  /** A line of a done step's summary, such as an address line. */
  doneStepDetail: (page: Page, step: CheckoutStep, text: string) =>
    checkoutPages.step(page, step).getByText(text, { exact: true }),
  /** The edit link of a done step. */
  editStep: (page: Page, step: CheckoutStep) =>
    checkoutPages.step(page, step).getByRole('link', {
      name: `${t('checkout.complete.edit')} ${t(`checkout.steps.${step}.title`)}`,
      exact: true,
    }),
  /** The error toast the payment step shows after a declined or cancelled payment. */
  paymentFailedMessage: (page: Page) =>
    page.getByRole('alert').filter({
      has: page.getByText(t('checkout.paymentFailure'), { exact: true }),
    }),
  /** The cart summary beside the steps. */
  orderSummary: (page: Page) =>
    page.getByRole('region', { name: t('cart.summary.title'), exact: true }),
  /** The product links of the summary, one per cart line. */
  orderSummaryItems: (page: Page) =>
    checkoutPages.orderSummary(page).getByRole('link'),
  /** The button that shows the `count` lines a long summary holds back at first (desktop). */
  showMoreItems: (page: Page, count: number) =>
    checkoutPages.orderSummary(page).getByRole('button', {
      name: t('cart.moreProductsCount', { count }),
    }),
  /** The button that scrolls the summary's list to its end, while that end is out of view. */
  scrollToLastItem: (page: Page) =>
    checkoutPages.orderSummary(page).getByRole('button', {
      name: t('cart.addToCartModal.moreProducts'),
    }),
  /** The summary's shipping row with a shipping discount: the full price struck through, then the reduced one. */
  summaryDiscountedShipping: (page: Page) =>
    checkoutPages.orderSummary(page).getByText(discountedShippingRowText()),
  /** The full shipping price, struck through, in the summary's discounted shipping row. */
  summaryEarlierShipping: (page: Page) =>
    checkoutPages.summaryDiscountedShipping(page).getByRole('deletion'),
  /** The reduced shipping price in the summary's discounted shipping row. */
  summaryReducedShipping: (page: Page) =>
    checkoutPages.summaryDiscountedShipping(page).getByRole('insertion'),
  /** The toast naming the lines the cart asks for more of than there is in stock, after Buy now. */
  quantityAboveStockMessage: (page: Page, items: string) =>
    page
      .getByRole('status')
      .filter({ hasText: t('checkout.quantityAboveStock', { items }) }),
}

/** The shipping step's split over several addresses: per address, where it goes and how many of each line. */
export const shippingSplitForm = {
  toggle: (page: Page) =>
    checkoutPages.activeStep(page, 'shipping').getByRole('checkbox', {
      name: t('checkout.shipping.split.toggle'),
      exact: true,
    }),
  /** Address `number` (from 1), a region named after it. */
  address: (page: Page, number: number) =>
    checkoutPages.activeStep(page, 'shipping').getByRole('region', {
      name: t('checkout.shipping.split.addressHeading', { number }),
      exact: true,
    }),
  enterAddress: (page: Page, number: number) =>
    shippingSplitForm.address(page, number).getByRole('button', {
      name: t('checkout.shipping.split.enterAddress'),
      exact: true,
    }),
  /** The sheet the address form of address `number` opens in. */
  addressSheet: (page: Page, number: number) =>
    page.getByRole('dialog', {
      name: t('checkout.shipping.split.addressFormTitle', { number }),
      exact: true,
    }),
  useAddress: (page: Page, number: number) =>
    shippingSplitForm.addressSheet(page, number).getByRole('button', {
      name: t('checkout.shipping.split.useAddress'),
      exact: true,
    }),
  /** The quantity switcher of the line `name` (as the form labels it) for address `number`. */
  quantity: (page: Page, number: number, name: string) =>
    shippingSplitForm.address(page, number).getByRole('group', {
      name: t('checkout.shipping.split.quantityLabel', { name, number }),
      exact: true,
    }),
  /** Every quantity switcher of address `number`, one per cart line. */
  quantities: (page: Page, number: number) =>
    shippingSplitForm.address(page, number).getByRole('group', {
      name: tPattern('checkout.shipping.split.quantityLabel', { number }),
    }),
  /** The switcher's button that sets the line's quantity for that address to `to`. */
  setQuantity: (
    page: Page,
    number: number,
    name: string,
    direction: 'increaseTo' | 'decreaseTo',
    to: number
  ) =>
    shippingSplitForm.quantity(page, number, name).getByRole('button', {
      name: t(`common.quantitySwitcher.${direction}`, {
        label: t('checkout.shipping.split.quantityLabel', { name, number }),
        value: to,
      }),
      exact: true,
    }),
  /** A delivery method of address `number` on the delivery step, by the label it starts with. */
  deliveryMethod: (page: Page, number: number, option: string) =>
    checkoutPages
      .activeStep(page, 'deliveryMethod')
      .getByRole('radiogroup', {
        name: t('checkout.deliveryMethod.split.methodsLabel', { number }),
        exact: true,
      })
      .getByRole('radio', { name: new RegExp(`^${escapeRegExp(option)}`) }),
}

/** Reads the name the split form gives the cart's only line, from its quantity switcher for address 1. */
export async function readSplitLineName(page: Page): Promise<string> {
  const switcher = shippingSplitForm.quantities(page, 1)
  await expect(switcher).toHaveCount(1)
  const label = (await switcher.getAttribute('aria-label')) ?? ''
  const name = tCapture('checkout.shipping.split.quantityLabel', 'name', {
    number: 1,
  }).exec(label)?.[1]
  expect(name, 'the line name in its quantity label').toBeTruthy()
  return name ?? ''
}

/** Checks, retrying, that the checkout summary strikes through `price` and charges `reducedPrice` for shipping (cents). */
export async function expectDiscountedCheckoutShipping(
  page: Page,
  { price, reducedPrice }: { price: number; reducedPrice: number }
) {
  await expect(checkoutPages.summaryEarlierShipping(page)).toBeVisible()
  await expect(checkoutPages.summaryReducedShipping(page)).toBeVisible()
  await expect
    .poll(
      async () => ({
        price: await amountOf(checkoutPages.summaryEarlierShipping(page)),
        reducedPrice: await amountOf(
          checkoutPages.summaryReducedShipping(page)
        ),
      }),
      { message: 'checkout summary shipping: struck and reduced prices' }
    )
    .toEqual({ price, reducedPrice })
}

export const orderCompletePage = {
  heading: (page: Page) => h1(page, t('checkout.complete.thankYou')),
  /** The order-number line; any number matches. */
  orderNumber: (page: Page) =>
    layout.main(page).getByText(tPattern('checkout.complete.orderNumber')),
  /** The confirmation naming the order number and the e-mail it is sent to. */
  confirmation: (page: Page, values: { orderNumber: string; email: string }) =>
    layout
      .main(page)
      .getByText(tPattern('checkout.complete.confirmationMessage', values)),
  summary: (page: Page) =>
    page.getByRole('region', {
      name: t('checkout.complete.orderSummary'),
      exact: true,
    }),
  /** The order's product links in the order summary, one per order line. */
  items: (page: Page) => orderCompletePage.summary(page).getByRole('link'),
  item: (page: Page, name: string) =>
    layout.main(page).getByRole('link', { name, exact: true }),
  /** A line of the order details, such as the delivery method or an address line. */
  detail: (page: Page, text: string) =>
    layout.main(page).getByText(text, { exact: true }),
  /** Address `number` (from 1) of an order sent to several addresses: its lines, delivery method and items. */
  splitAddress: (page: Page, number: number) =>
    layout.main(page).getByRole('region', {
      name: t('shippingSplit.heading', { number }),
      exact: true,
    }),
}

/** Checks the confirmation sends `quantity` of `itemName` to address `number`, at `address` by `deliveryMethod`. */
export async function expectSplitAddressConfirmed(
  page: Page,
  number: number,
  {
    address,
    deliveryMethod,
    itemName,
    quantity,
  }: {
    address: Address
    deliveryMethod: string
    itemName: string
    quantity: number
  }
) {
  const entry = orderCompletePage.splitAddress(page, number)
  for (const line of addressLines(address)) {
    await expect(entry.getByText(line, { exact: true })).toBeVisible()
  }
  await expect(
    entry.getByText(t('shippingSplit.method', { name: deliveryMethod }), {
      exact: true,
    })
  ).toBeVisible()
  await expect(entry.getByRole('listitem')).toHaveText([
    t('shippingSplit.line', { quantity, name: itemName }),
  ])
}

/** Checks the done billing and shipping steps still show the test-data address. */
export async function expectAddressesKept(page: Page) {
  for (const step of ['billing', 'shipping'] as const) {
    for (const line of ADDRESS_LINES) {
      await expect(checkoutPages.doneStepDetail(page, step, line)).toBeVisible()
    }
  }
}

/** Accepts the terms on the review step and buys, which opens the payment page. */
export async function placeOrder(page: Page) {
  await checkoutPages.acceptTerms(page).click()
  await checkoutPages.buyNow(page).click()
}

/** Reads the one cart line's name and the total from the checkout summary. */
export async function readOneLineSummary(page: Page) {
  await expect(checkoutPages.orderSummaryItems(page)).toHaveCount(1)
  const itemName = await checkoutPages.orderSummaryItems(page).innerText()
  return { itemName, total: await readSummaryTotal(page) }
}

/** Checks the confirmation of a one-line order to the test-data address; returns its number. */
export async function expectOrderConfirmation(
  page: Page,
  order: {
    email: string
    itemName: string
    total: string
    paymentMethod: string
  }
): Promise<string> {
  await expect(orderCompletePage.heading(page)).toBeVisible()
  const orderNumber = await readOrderNumber(page)
  await expect(
    orderCompletePage.confirmation(page, { orderNumber, email: order.email })
  ).toBeVisible()
  await expect(orderCompletePage.items(page)).toHaveCount(1)
  await expect(orderCompletePage.item(page, order.itemName)).toBeVisible()
  await expect(
    summaryTotal(orderCompletePage.summary(page), order.total)
  ).toBeVisible()
  await expect(
    orderCompletePage.detail(page, TEST_DATA.deliveryMethod.name)
  ).toBeVisible()
  await expect(
    orderCompletePage.detail(page, order.paymentMethod)
  ).toBeVisible()
  for (const line of ADDRESS_LINES) {
    await expect(orderCompletePage.detail(page, line)).toBeVisible()
  }
  return orderNumber
}

/** Reads the order number from the confirmation's order-number line. */
// Any text: commercetools may show the order id instead of a number
const readOrderNumber = (page: Page) =>
  readMatch(
    orderCompletePage.orderNumber(page),
    tCapture('checkout.complete.orderNumber', 'orderNumber'),
    'order number'
  )

/** Label of a form field; the storefront marks required ones with a trailing `*`. */
const fieldName = (labelKey: string) =>
  new RegExp(`^${escapeRegExp(t(labelKey))}\\*?$`)

const addressFieldName = (key: string) =>
  fieldName(`address.form.fields.${key}`)

// Country names come from the browser's Intl in the storefront's locale, not core/i18n
const countryName = (countryCode: string) =>
  new Intl.DisplayNames([LOCALE], { type: 'region' }).of(countryCode) ??
  countryCode

/** The address form inside `scope`: its text fields by their keys under `address.form.fields`, and the country select. */
export const addressForm = {
  field: (scope: Locator, key: string) =>
    scope.getByRole('textbox', { name: addressFieldName(key) }),
  country: (scope: Locator) =>
    scope.getByRole('combobox', {
      name: t('address.form.fields.country'),
      exact: true,
    }),
  /** The select's options open in a portal, outside the form. */
  countryOption: (page: Page, countryCode: string) =>
    page.getByRole('option', { name: countryName(countryCode), exact: true }),
}

/** Fills these text fields of the address form inside `scope`, by their keys under `address.form.fields`. */
export async function fillAddressFields(
  scope: Locator,
  fields: Record<string, string>
) {
  for (const [key, value] of Object.entries(fields)) {
    await addressForm.field(scope, key).fill(value)
  }
}

/** Fills the address form inside `scope` with the test-data address (or `address`) and the e-mail. */
export async function fillAddressForm(
  scope: Locator,
  email: string,
  address: Address = TEST_DATA.address
) {
  const { countryCode, ...fields } = address
  await fillAddressFields(scope, { ...fields, email })
  await addressForm.country(scope).click()
  await addressForm.countryOption(scope.page(), countryCode).click()
  await expect(addressForm.country(scope)).toContainText(
    countryName(countryCode)
  )
}

/** Checks an e-mail field is marked invalid and described by the message showing the expected format. */
export async function expectEmailFormatError(field: Locator) {
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toHaveAccessibleDescription(
    t('common.errors.emailInvalid')
  )
}

/** Reads the total the checkout summary shows, to compare it with the order's later. */
const readSummaryTotal = (page: Page) =>
  readTotal(checkoutPages.orderSummary(page))

/** The account's order list, newest first; each order is named by its number. */
export const orderHistoryPage = {
  list: (page: Page) =>
    layout.main(page).getByRole('list', {
      name: t('account.myAccount.ordersLabel'),
      exact: true,
    }),
  orders: (page: Page) =>
    orderHistoryPage
      .list(page)
      .getByRole('listitem', { name: tPattern('orderHistory.orderNumber') }),
  order: (page: Page, orderNumber: string) =>
    orderHistoryPage.list(page).getByRole('listitem', {
      name: t('orderHistory.orderNumber', { orderNumber }),
      exact: true,
    }),
  viewOrder: (page: Page, orderNumber: string) =>
    orderHistoryPage
      .order(page, orderNumber)
      .getByRole('link', { name: t('orderHistory.viewOrder'), exact: true }),
  /** An order's "Order again" action; its name carries the order number. */
  orderAgain: (page: Page, orderNumber: string) =>
    orderHistoryPage.order(page, orderNumber).getByRole('button', {
      name: `${t('orderHistory.orderAgain.button')} ${t('orderHistory.orderNumber', { orderNumber })}`,
      exact: true,
    }),
  filters: (page: Page) =>
    layout.main(page).getByRole('search', {
      name: t('orderHistory.filters.label'),
      exact: true,
    }),
  orderNumberFilter: (page: Page) =>
    orderHistoryPage.filters(page).getByRole('textbox', {
      name: t('orderHistory.filters.orderNumber'),
      exact: true,
    }),
  searchOrders: (page: Page) =>
    orderHistoryPage.filters(page).getByRole('button', {
      name: t('orderHistory.filters.search'),
      exact: true,
    }),
}

/** Filters the open order list by an order number and waits for the URL to carry it. */
export async function filterOrdersByNumber(page: Page, orderNumber: string) {
  await orderHistoryPage.orderNumberFilter(page).fill(orderNumber)
  await orderHistoryPage.searchOrders(page).click()
  await expect(page).toHaveURL(
    withSearchParam(SEARCH_PARAM_ORDER_NUMBER, orderNumber)
  )
}

/** Checks the cart sheet "Order again" opened says every line was added, and holds exactly these lines at these quantities. */
export async function expectReorderedSheet(
  page: Page,
  lines: { name: string; quantity: number }[]
) {
  const pieces = lines.reduce((sum, { quantity }) => sum + quantity, 0)
  const sheet = addToCartDialog.dialog(page, pieces)
  await expect(sheet).toBeVisible()
  await expect(sheet).toHaveAccessibleDescription(
    t('orderHistory.orderAgain.added')
  )
  await expect(cartLines.all(sheet)).toHaveCount(lines.length)
  for (const { name, quantity } of lines) {
    await expect(cartLines.quantity(sheet, name, quantity)).toBeVisible()
  }
}

/** Checks the order list shows exactly these orders, in this order. */
export async function expectOrderList(page: Page, orderNumbers: string[]) {
  await expect(orderHistoryPage.list(page)).toBeVisible()
  // Attributes, not a locator check: no retrying check compares several elements' names in order
  await expect
    .poll(
      () =>
        orderHistoryPage
          .orders(page)
          .evaluateAll((items) =>
            items.map((item) => item.getAttribute('aria-label'))
          ),
      { message: 'orders listed, newest first' }
    )
    .toEqual(
      orderNumbers.map((orderNumber) =>
        t('orderHistory.orderNumber', { orderNumber })
      )
    )
}

export const orderDetailPage = {
  heading: (page: Page) => h1(page, t('account.myAccount.orderDetailLabel')),
  orderNumber: (page: Page, orderNumber: string) =>
    layout.main(page).getByRole('heading', {
      name: t('orderHistory.orderTitle', { orderNumber }),
      exact: true,
    }),
  // The status as screen readers hear it: the progress names the order's state
  status: (page: Page, state: string) =>
    layout.main(page).getByRole('progressbar', {
      name: t('orderHistory.orderStatusAria', {
        state: t(`orderHistory.orderState.${state}`),
      }),
      exact: true,
    }),
  lines: (page: Page) =>
    layout
      .main(page)
      .getByRole('list', { name: t('orderHistory.items'), exact: true })
      .getByRole('listitem'),
  line: (page: Page, name: string) =>
    orderDetailPage
      .lines(page)
      .filter({ has: page.getByText(name, { exact: true }) }),
  moreDetails: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('orderHistory.moreDetails'),
      exact: true,
    }),
  address: (page: Page, kind: 'shippingAddress' | 'billingAddress') =>
    layout
      .main(page)
      .getByRole('region', { name: t(`orderHistory.${kind}`), exact: true }),
  total: (page: Page, amount: string) =>
    layout
      .main(page)
      .getByText(
        new RegExp(
          `^${escapeRegExp(t('orderHistory.total'))}\\s*\\(${escapeRegExp(
            t('orderHistory.taxNote')
          )}\\)\\s*${amountPattern(amount)}$`
        )
      ),
}

/** An address as the order detail names it in one line: its lines and its country, comma-separated. */
const addressInOneLine = (address: Address) =>
  [...addressLines(address), t(`common.countries.${address.countryCode}`)].join(
    ', '
  )

/** The order detail's deliveries, and its returns: the dialog that requests one and the items returned. */
export const orderDeliveries = {
  /** The deliveries sent to `address`, listed under a heading naming it (an order sent to several addresses). */
  to: (page: Page, address: Address) =>
    layout
      .main(page)
      .getByRole('listitem')
      .filter({
        has: page.getByRole('heading', {
          name: t('orderHistory.deliveriesTo', {
            address: addressInOneLine(address),
          }),
          exact: true,
        }),
      }),
  /** Each delivery inside `scope`, headed by its number. */
  deliveries: (scope: Locator) =>
    scope.getByRole('listitem').filter({
      has: scope.page().getByRole('heading', {
        name: tPattern('orderHistory.deliveryNumber'),
      }),
    }),
  /** A delivery's item line: its name and the quantity in it. */
  item: (scope: Locator, name: string, quantity: number) =>
    scope.getByRole('listitem').filter({
      has: scope.page().getByText(name, { exact: true }),
      hasText: `${t('orderHistory.quantity')}: ${quantity}`,
    }),
  /** A parcel's tracking link, named after its tracking number. */
  trackingLink: (scope: Locator) =>
    scope.getByRole('link', {
      name: tPattern('orderHistory.trackParcelLabel'),
    }),
}

export const orderReturns = {
  start: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('orderHistory.returns.start'),
      exact: true,
    }),
  dialog: (page: Page) =>
    page.getByRole('dialog', {
      name: t('orderHistory.returns.dialogTitle'),
      exact: true,
    }),
  item: (page: Page, name: string) =>
    orderReturns.dialog(page).getByRole('checkbox', {
      name: t('orderHistory.returns.selectItem', { name }),
      exact: true,
    }),
  reason: (page: Page) =>
    orderReturns.dialog(page).getByRole('combobox', {
      name: t('orderHistory.returns.reason'),
      exact: true,
    }),
  /** The select's options open in a portal, outside the dialog's content. */
  reasonOption: (page: Page, reason: string) =>
    page.getByRole('option', {
      name: t(`orderHistory.returns.reasons.${reason}`),
      exact: true,
    }),
  /** The plus button of a picked item's quantity, named after the quantity it sets. */
  increaseQuantity: (page: Page, name: string, to: number) =>
    orderReturns
      .dialog(page)
      .getByRole('group', {
        name: t('orderHistory.returns.quantity', { name }),
        exact: true,
      })
      .getByRole('button', {
        name: t('common.quantitySwitcher.increaseTo', {
          label: t('orderHistory.returns.quantity', { name }),
          value: to,
        }),
        exact: true,
      }),
  submit: (page: Page) =>
    orderReturns.dialog(page).getByRole('button', {
      name: t('orderHistory.returns.submit'),
      exact: true,
    }),
  /** The items returned so far, one line each. */
  returnedItems: (page: Page) =>
    layout
      .main(page)
      .getByRole('list', {
        name: t('orderHistory.returns.returnedItems'),
        exact: true,
      })
      .getByRole('listitem'),
}

/** Checks the order detail lists one delivery to `address`, holding `quantity` of `itemName` and a tracking link. */
export async function expectDeliveryTo(
  page: Page,
  address: Address,
  { itemName, quantity }: { itemName: string; quantity: number }
) {
  const deliveries = orderDeliveries.deliveries(
    orderDeliveries.to(page, address)
  )
  await expect(deliveries).toHaveCount(1)
  await expect(
    orderDeliveries.item(deliveries, itemName, quantity)
  ).toBeVisible()
  await expect(orderDeliveries.trackingLink(deliveries)).toBeVisible()
}

/** Requests the return of `quantity` pieces of `itemName` for the reason `doesNotFit`, and waits for the dialog to close. */
export async function requestReturn(
  page: Page,
  itemName: string,
  quantity: number
) {
  await orderReturns.start(page).click()
  // Picking the item returns one piece
  await orderReturns.item(page, itemName).check()
  for (let to = 2; to <= quantity; to++) {
    await orderReturns.increaseQuantity(page, itemName, to).click()
  }
  await orderReturns.reason(page).click()
  await orderReturns.reasonOption(page, 'doesNotFit').click()
  await orderReturns.submit(page).click()
  await expect(orderReturns.dialog(page)).toBeHidden()
}

/** Checks the order detail lists one returned item: `quantity` pieces of `itemName`, its return requested. */
export async function expectReturnRequested(
  page: Page,
  itemName: string,
  quantity: number
) {
  const items = orderReturns.returnedItems(page)
  await expect(items).toHaveCount(1)
  await expect(items).toContainText(
    t('orderHistory.returns.itemLine', { quantity, name: itemName })
  )
  await expect(items).toContainText(t('orderHistory.returns.status.requested'))
}

/** Checks an order's detail page shows its number, its status (a new order is open), its one line, the test-data address for shipping and billing under more details, and its total. */
export async function expectOneLineOrderDetail(
  page: Page,
  order: { orderNumber: string; itemName: string; total: string }
) {
  await expect(
    orderDetailPage.orderNumber(page, order.orderNumber)
  ).toBeVisible()
  await expect(orderDetailPage.status(page, 'Open')).toBeVisible()
  await expect(orderDetailPage.lines(page)).toHaveCount(1)
  await expect(orderDetailPage.line(page, order.itemName)).toBeVisible()
  await orderDetailPage.moreDetails(page).click()
  for (const kind of ['shippingAddress', 'billingAddress'] as const) {
    for (const line of ADDRESS_LINES) {
      await expect(
        orderDetailPage.address(page, kind).getByText(line, { exact: true })
      ).toBeVisible()
    }
  }
  await expect(orderDetailPage.total(page, order.total)).toBeVisible()
}

export const authSubpages = {
  resetPasswordTokenRequired: (page: Page) =>
    page.getByText(t('account.resetPassword.errors.tokenRequired')),
  forgotPasswordSuccess: (page: Page) =>
    h1(page, t('account.forgotPassword.successTitle')),
  forgotPasswordSuccessDescription: (page: Page) =>
    page.getByText(t('account.forgotPassword.successDescription')),
  registrationSuccess: (page: Page) =>
    h1(page, t('account.registrationSuccess.title')),
  verifyEmailTokenRequired: (page: Page) =>
    page.getByText(t('account.registrationSuccess.errors.tokenRequired')),
}

/** The demo's provider switcher at /setup: one group per category, one option per installed integration. */
export const setupPage = {
  category: (page: Page, category: string) =>
    layout.main(page).getByRole('group', {
      name: t(`integrationSelector.categories.${category}`),
    }),
  /** An option by its declared name; its button reads "<name> Select" or "<name> Selected" */
  option: (page: Page, category: string, name: string) =>
    setupPage.category(page, category).getByRole('button', {
      name: new RegExp(
        `^${escapeRegExp(name)} (${escapeRegExp(t('integrationSelector.select'))}|${escapeRegExp(t('integrationSelector.selected'))})$`
      ),
    }),
}

/** The mock psp's pretend provider page; its labels come from the mock's test data. */
export const demoPaymentPage = {
  heading: (page: Page) => h1(page, MOCK_PSP_PAGE.heading),
  payNow: (page: Page) =>
    page.getByRole('link', { name: MOCK_PSP_PAGE.payNow }),
  payConfirmedLater: (page: Page) =>
    page.getByRole('link', { name: MOCK_PSP_PAGE.payConfirmedLater }),
  fail: (page: Page) => page.getByRole('link', { name: MOCK_PSP_PAGE.fail }),
  cancel: (page: Page) =>
    page.getByRole('link', { name: MOCK_PSP_PAGE.cancel }),
}

/** Pays on the demo payment page and waits for the order confirmation route. */
export async function payOnDemoPaymentPage(page: Page) {
  await demoPaymentPage.payNow(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete))
}

/** Declines the payment on the demo payment page and waits for the payment step. */
export async function declineOnDemoPaymentPage(page: Page) {
  await demoPaymentPage.fail(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('payment')))
}

/** Matches a document title of this page title: the layout's template ends it with the site name. */
export const pageTitle = (title: string) =>
  new RegExp(`^${escapeRegExp(title)}( \\| .+)?$`)

/** Matches the page URL once it is at this storefront path (query string allowed unless `query: false`); /de/cart is not at /cart. */
export const atPath = (
  path: string,
  { query = true }: { query?: boolean } = {}
) =>
  new RegExp(`^[a-z]+://[^/]+${escapeRegExp(path)}${query ? '(\\?.*)?' : ''}$`)

/** Matches a URL on this origin (scheme, host and port), at any path; Next writes the root as the bare origin. */
export const onOrigin = (origin: string) =>
  new RegExp(`^${escapeRegExp(origin)}(/|$)`)

/**
 * Opens a route and checks the storefront answered it, rather than a 404 or an
 * error page. A page without a level-1 heading passes `{ heading: false }`.
 * Returns the response's headers.
 */
export async function openRoute(
  page: Page,
  path: string,
  { heading = true }: { heading?: boolean } = {}
) {
  const response = await page.goto(path)
  expect(response?.status(), `status of ${path}`).toBeLessThan(400)
  if (heading) {
    await expect(layout.pageHeadings(page)).not.toHaveCount(0)
  }
  return response?.headers() ?? {}
}

/** Opens `path` with the HTTP cache off, checks it stayed there, and checks the scripts that arrived before `load`, gzipped, stay within the budget of `route`. */
export async function expectFirstLoadJsWithinBudget(
  page: Page,
  route: keyof typeof ROUTE_FIRST_LOAD_JS_KB,
  path: string
) {
  // Chromium only (both journey projects): earlier steps must not serve scripts from cache
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })

  // Off the previous page first: its late scripts are neither counted nor read after it is gone,
  // and the next `load` is the measured page's
  await page.goto('about:blank')

  const scripts: Promise<{ url: string; bytes: number }>[] = []
  const onResponse = (response: Response) => {
    if (response.request().resourceType() === 'script') {
      scripts.push(
        response
          .body()
          .then((body) => ({ url: response.url(), bytes: gzippedBytes(body) }))
      )
    }
  }
  page.on('response', onResponse)
  // Chunks loaded after `load` (next/dynamic) are left to the chunk budget
  page.once('load', () => page.off('response', onResponse))
  await openRoute(page, path)
  // A checkout guard's redirect would measure another page
  await expect(page).toHaveURL(atPath(path))

  const loaded = (await Promise.all(scripts)).sort((a, b) => b.bytes - a.bytes)
  // A measurement that caught nothing would pass at 0 kB
  expect(loaded, `scripts loaded by ${path} before load`).not.toHaveLength(0)
  const total = loaded.reduce((sum, { bytes }) => sum + bytes, 0)
  const list = loaded
    .map(({ url, bytes }) => `${(bytes / KB).toFixed(1)} kB ${url}`)
    .join('\n')
  const budget = ROUTE_FIRST_LOAD_JS_KB[route]
  expect(
    total,
    `first-load JS of ${path}: ${(total / KB).toFixed(1)} kB, budget ${budget} kB\n${list}`
  ).toBeLessThanOrEqual(budget * KB)
}

/** Opens the test-data category and returns the names and product pages of `count` products it lists, each under a name no other tile uses. */
export async function findProducts(
  page: Page,
  count: number
): Promise<{ name: string; href: string }[]> {
  await openRoute(page, ROUTES.category)
  const tiles = productList.tiles(page)
  await expect
    .poll(() => tiles.count(), { message: `at least ${count} product tiles` })
    .toBeGreaterThanOrEqual(count)
  // Test data, not a locator: any product the category lists will do, so read
  // every tile's link and take some instead of pointing at a tile by position
  const tileLinks = await tiles.evaluateAll((links) =>
    links.map((link) => ({
      label: link.getAttribute('aria-label') ?? '',
      href: link.getAttribute('href') ?? '',
    }))
  )
  // Cart lines and product cards are told apart by name, so a pick's name is no other tile's
  const names = tileLinks.map(
    ({ label }) => productLinkLabel.exec(label)?.[1] ?? ''
  )
  const picked: { name: string; href: string }[] = []
  for (const [index, { href }] of tileLinks.entries()) {
    const name = names[index]
    const path = href.split('?')[0]
    if (
      picked.length < count &&
      names.indexOf(name) === names.lastIndexOf(name) &&
      picked.every((other) => other.href.split('?')[0] !== path)
    ) {
      picked.push({ name, href })
    }
  }
  expect(
    picked.length,
    `${count} products under names no other tile uses among ${tileLinks.map(({ label }) => label).join(', ')}`
  ).toBe(count)
  for (const { href } of picked) {
    expect(href, 'product tile link').toMatch(/\/p\/.+variantId=/)
  }
  return picked
}

/** Opens the test-data category and returns the product pages of `count` products it lists, each under a name no other tile uses. */
export async function findProductUrls(
  page: Page,
  count: number
): Promise<string[]> {
  return (await findProducts(page, count)).map(({ href }) => href)
}

/** Opens the test-data category and returns the URL of a product it lists. */
export async function findProductUrl(page: Page): Promise<string> {
  const [href] = await findProductUrls(page, 1)
  return href
}

/** Expires the journey storefront's Data Cache, so its next render fetches from the BFF. */
export async function expireStorefrontCache(request: APIRequestContext) {
  const res = await request.get(`${STOREFRONT_URL}/api/e2e/revalidate`)
  expect(res.ok(), 'storefront cache revalidation').toBe(true)
}

/** Opens `path` and checks it answers 404 with the not-found page, at its own URL (not by a redirect). */
export async function expectNotFound(page: Page, path: string) {
  const response = await page.goto(path)
  expect(response?.status(), `status of ${path}`).toBe(404)
  await expect(page).toHaveURL(atPath(path))
  await expect(notFoundPage.heading(page)).toBeVisible()
}

/** Status of a storefront page fetched without a browser (only its server talks to the BFF). */
export async function storefrontStatus(
  request: APIRequestContext,
  path: string
) {
  return (await request.get(`${STOREFRONT_URL}${path}`)).status()
}

/** Opens the demo's provider switcher. */
export async function openSetup(page: Page) {
  await openRoute(page, ROUTES.setup, { heading: false })
  await expect(setupPage.category(page, 'commerce')).toBeVisible()
}

/** Chooses an integration at /setup and waits until the page, reloaded with the new selection, shows it chosen. */
export async function chooseIntegration(
  page: Page,
  category: string,
  name: string
) {
  await setupPage.option(page, category, name).click()
  await expect(setupPage.option(page, category, name)).toHaveAttribute(
    'aria-pressed',
    'true'
  )
}

/** The visitor's selection (the integrations cookie /setup sets); undefined on the config's defaults. */
export async function visitorSelection(context: BrowserContext) {
  const cookies = await context.cookies()
  return cookies.find(({ name }) => name === 'integrations')?.value
}

/** The events pushed to the page's analytics data layer so far. */
export async function dataLayerEvents(page: Page): Promise<unknown[]> {
  return page.evaluate(() =>
    (
      (window as unknown as { dataLayer?: { event?: unknown }[] }).dataLayer ??
      []
    ).map(({ event }) => event)
  )
}

/** The value of a cookie of `context`, or undefined when it is not (or no longer) set. */
export async function cookieValue(context: BrowserContext, name: string) {
  return (await context.cookies()).find((cookie) => cookie.name === name)?.value
}

/**
 * Opens a route and waits until the header, hydrated, has asked the BFF for the
 * cart and, in a shop with sign-in, who is signed in. The open consent banner
 * hides the headings from roles, so none is checked.
 */
export async function openAndAwaitHeaderQueries(page: Page, path: string) {
  const answers = [
    page.waitForResponse(`${BFF_URL}/cart`),
    ...(SIGNS_IN ? [page.waitForResponse(`${BFF_URL}/customer/me`)] : []),
  ]
  await openRoute(page, path, { heading: false })
  await Promise.all(answers)
}

/** The names of all the browser keeps for the open page, each after its kind: `cookie`, `localStorage` or `sessionStorage`. */
export async function storedNames(page: Page): Promise<string[]> {
  const cookies = await page.context().cookies()
  const stored = await page.evaluate(() => [
    ...Object.keys(localStorage).map((key) => `localStorage ${key}`),
    ...Object.keys(sessionStorage).map((key) => `sessionStorage ${key}`),
  ])
  return [...cookies.map(({ name }) => `cookie ${name}`), ...stored]
}
