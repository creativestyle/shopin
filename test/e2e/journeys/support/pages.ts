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
} from '@playwright/test'
import { ITEMS_PER_PAGE, type SortOption } from '@config/constants'
import { STOREFRONT_URL } from '../../config'
import { escapeRegExp, t, tCapture, tPattern } from './i18n'
import { ROUTES } from './test-data'

export const layout = {
  header: (page: Page) => page.getByRole('banner'),
  main: (page: Page) => page.getByRole('main'),
  /** Every level-1 heading: CMS pages can hold more than one. */
  pageHeadings: (page: Page) => page.getByRole('heading', { level: 1 }),
}

export const productList = {
  tiles: (page: Page) =>
    layout
      .main(page)
      .getByRole('link', { name: tPattern('productCard.linkAriaLabel') }),
  tile: (page: Page, name: string) =>
    layout.main(page).getByRole('link', {
      name: t('productCard.linkAriaLabel', { name }),
      exact: true,
    }),
}

const PRODUCT_HREF = /\/p\/[^/?#]+/

/** The product page a product link leads to. */
export async function readProductHref(link: Locator): Promise<string> {
  const href = await link.getAttribute('href')
  expect(href, 'product link').toMatch(PRODUCT_HREF)
  return href ?? ''
}

// Playwright's role selectors ignore `inert`; the phone menu keeps its other levels in the DOM as inert
const outsideInert = (page: Page) => page.locator(':not([inert], [inert] *)')

/** The main navigation: links in the header on desktop, a menu sheet on the phone. */
const mainNavigation = {
  link: (page: Page, name: string) =>
    layout.header(page).getByRole('link', { name, exact: true }),
  logo: (page: Page) =>
    layout
      .header(page)
      .getByRole('link', { name: t('common.logoHomeLink'), exact: true }),
  menuButton: (page: Page) =>
    layout
      .header(page)
      .getByRole('button', { name: t('common.toggleMobileMenu'), exact: true }),
  menu: (page: Page) =>
    page.getByRole('dialog', { name: t('common.navigation'), exact: true }),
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
  // The menu button is server-rendered: a tap before hydration does nothing, so tap again while it stays closed
  await expect(async () => {
    if (!(await mainNavigation.menu(page).isVisible())) {
      await mainNavigation.menuButton(page).click()
    }
    await expect(mainNavigation.menu(page)).toBeVisible({ timeout: 1_000 })
  }).toPass()
  await mainNavigation.menuEntry(page, name).click()
  await mainNavigation.viewAll(page).click()
  await expect(mainNavigation.menu(page)).toBeHidden()
}

const startsWith = (text: string) => new RegExp(`^${escapeRegExp(text)}`)
const h1 = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name })

// What only each route renders: the CMS catch-all would answer a removed route
// with a generic page, so a route check looks for these, not just any page

export const categoryPage = {
  sortBy: (page: Page) =>
    page.getByRole('combobox', { name: t('productCollection.topbar.sortBy') }),
  sortOption: (page: Page, option: SortOption) =>
    page.getByRole('option', {
      name: t(`productCollection.sorting.${option}`),
      exact: true,
    }),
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
  const label = categoryPage.facetOptionText(page, option)
  await expect(label).toBeVisible()
  // Test data, not a check: the count depends on the catalog
  const count = facetOptionLabel(option).exec(
    (await label.textContent())?.trim() ?? ''
  )?.[1]
  expect(count, `product count of ${facet}: ${option}`).toMatch(/^\d+$/)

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

/** Chooses a sort order and waits until the list is sorted by it. */
export async function chooseSort(page: Page, option: SortOption) {
  await categoryPage.sortBy(page).click()
  await categoryPage.sortOption(page, option).click()
  await expect(categoryPage.sortBy(page)).toHaveText(
    t(`productCollection.sorting.${option}`)
  )
}

/** Matches a URL whose query has this parameter value. */
export const withSearchParam = (name: string, value: string) => (url: URL) =>
  url.searchParams.get(name) === value

export const productPage = {
  buyBox: (page: Page) =>
    page.getByRole('complementary').filter({
      has: page.getByRole('button', { name: t('product.buyBox.addToBasket') }),
    }),
  addToBasket: (page: Page) =>
    productPage
      .buyBox(page)
      .getByRole('button', { name: t('product.buyBox.addToBasket') }),
  heading: (page: Page, name: string) =>
    productPage
      .buyBox(page)
      .getByRole('heading', { level: 1, name, exact: true }),
  /** One per option the variants differ by (color, size, …), named by its label. */
  optionGroups: (page: Page) => productPage.buyBox(page).getByRole('group'),
  option: (page: Page, group: string, option: string) =>
    productPage
      .buyBox(page)
      .getByRole('group', { name: group, exact: true })
      .getByRole('button', { name: option, exact: true }),
  // Every integration words its discount badge as the percentage off, e.g. -10%
  discountBadge: (page: Page) => productPage.buyBox(page).getByText(/^-\d+%$/),
  earlierPrice: (page: Page) => productPage.buyBox(page).getByRole('deletion'),
  reducedPrice: (page: Page) => productPage.buyBox(page).getByRole('insertion'),
  lowestPriceOf30Days: (page: Page) =>
    productPage
      .buyBox(page)
      .getByText(startsWith(t('product.buyBox.omnibusPrice'))),
}

/** The amount of a price text in minor units, to compare two prices of one currency. */
const amountOf = async (price: Locator) =>
  Number(((await price.textContent()) ?? '').replace(/\D/g, ''))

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
 */
export async function pickOtherVariant(page: Page): Promise<string> {
  const shown = new URL(page.url()).searchParams.get('variantId')
  expect(shown, 'the product page shows a variant').toBeTruthy()
  await expect(productPage.optionGroups(page)).not.toHaveCount(0)
  // Test data, not a check: any option that leads to another variant will do.
  // With every option of the shown variant selected, an enabled unselected one does.
  // Attributes, not roles: swatches and sizes mark selection with aria-selected,
  // which Playwright's role filters do not read on buttons
  const choices = await productPage.optionGroups(page).evaluateAll((groups) =>
    groups.flatMap((group) => {
      const name =
        document
          .getElementById(group.getAttribute('aria-labelledby') ?? '')
          ?.textContent?.trim() ?? ''
      return Array.from(group.querySelectorAll('button'))
        .filter(
          (button) =>
            !button.disabled &&
            (button.getAttribute('aria-selected') === 'false' ||
              button.getAttribute('aria-pressed') === 'false')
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
  const [choice] = choices
  expect(choice, 'an option leading to another variant').toBeTruthy()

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

/** Adds the shown variant to the cart and checks the storefront asked the BFF for exactly that variant. */
export async function addToBasket(page: Page, variantId: string) {
  const added = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname.endsWith('/cart/items')
  )
  await productPage.addToBasket(page).click()
  const request = await added
  expect(request.postDataJSON(), 'add-to-cart request').toMatchObject({
    variantId,
    quantity: 1,
  })
  expect((await request.response())?.ok(), 'add-to-cart response').toBe(true)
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

const cartLineLabel = tCapture('cart.item.quantityFor', 'name')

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

/** The product name of the only line of the cart shown inside `scope`. */
export async function readOnlyCartLine(scope: Locator): Promise<string> {
  await expect(cartLines.all(scope)).toHaveCount(1)
  // Test data, not a check: the line's name depends on the integration
  const name = cartLineLabel.exec(
    (await cartLines.all(scope).getAttribute('aria-label')) ?? ''
  )?.[1]
  expect(name, 'cart line product name').toBeTruthy()
  return name ?? ''
}

export const searchPage = {
  heading: (page: Page) => h1(page, startsWith(t('searchResults.titlePrefix'))),
}

export const cartPage = {
  heading: (page: Page, count: number) =>
    h1(page, t('cart.titleWithCount', { count })),
}

/** Text of a price summary's total row; without an amount, any amount (captured). */
const totalRowText = (amount?: string) =>
  new RegExp(
    `^${escapeRegExp(t('cart.summary.total'))}\\s*\\(${escapeRegExp(
      t('cart.summary.taxNote')
    )}\\)\\s*${
      // Any spaces match: some currencies use non-breaking ones
      amount ? escapeRegExp(amount).replace(/\s+/g, '\\s+') : '(.+?)'
    }\\s*$`
  )

/** The total row of the price summary inside `scope`. */
export const summaryTotal = (scope: Locator, amount?: string) =>
  scope.getByText(totalRowText(amount))

/** Reads the total of the price summary inside `scope`, to compare it with another summary's. */
export async function readTotal(scope: Locator): Promise<string> {
  const row = summaryTotal(scope)
  await expect(row).toBeVisible()
  // Test data, not a check: the amount depends on the cart
  const amount = totalRowText().exec(
    (await row.textContent())?.trim() ?? ''
  )?.[1]
  expect(amount, 'summary total').toBeTruthy()
  return amount ?? ''
}

export const wishlistPage = {
  heading: (page: Page) => h1(page, startsWith(t('wishlist.title'))),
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
}

export const accountPages = {
  overviewHeading: (page: Page) =>
    h1(page, tPattern('account.myAccount.overviewWelcomeMessage')),
  ordersHeading: (page: Page) => h1(page, t('account.myAccount.ordersLabel')),
  myDataHeading: (page: Page) => h1(page, t('account.myAccount.myDataLabel')),
  /** The selected tab of My Data: personalDataLabel, addressesLabel or changePasswordLabel. */
  myDataTab: (page: Page, labelKey: string) =>
    page.getByRole('tab', {
      name: t(`account.myAccount.${labelKey}`),
      selected: true,
    }),
}

export const checkoutPages = {
  /** The active step, a region named after the step. */
  activeStep: (page: Page, step: string) =>
    page.getByRole('region', { name: t(`checkout.steps.${step}.title`) }),
  paymentCallbackHeading: (page: Page) =>
    h1(page, t('checkout.paymentProcessing')),
}

export const orderDetailPage = {
  heading: (page: Page) => h1(page, t('account.myAccount.orderDetailLabel')),
}

export const authSubpages = {
  resetPasswordTokenRequired: (page: Page) =>
    page.getByText(t('account.resetPassword.errors.tokenRequired')),
  forgotPasswordSuccess: (page: Page) =>
    page.getByText(t('account.forgotPassword.successTitle')),
  verifyEmailTokenRequired: (page: Page) =>
    page.getByText(t('account.registrationSuccess.errors.tokenRequired')),
}

// The demo payment provider page is not translated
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

export const mockedPaymentPage = {
  payNow: (page: Page) => page.getByRole('button', { name: 'Pay Now' }),
}

/** Matches the page URL once it is at this storefront path (query string allowed). */
export const atPath = (path: string) =>
  new RegExp(`${escapeRegExp(path)}(\\?.*)?$`)

/**
 * Opens a route and checks the storefront answered it, rather than a 404 or an
 * error page. A page without a level-1 heading passes `{ heading: false }`.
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
}

/** Opens the test-data category and returns the URL of a product it lists. */
export async function findProductUrl(page: Page): Promise<string> {
  await openRoute(page, ROUTES.category)
  const tiles = productList.tiles(page)
  await expect(tiles).not.toHaveCount(0)
  // Test data, not a locator: any product the category lists will do, so read
  // every tile's link and take one instead of pointing at a tile by position
  const [href] = await tiles.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href') ?? '')
  )
  expect(href, 'product tile link').toMatch(/\/p\/.+variantId=/)
  return href
}

/** Expires the journey storefront's Data Cache, so its next render fetches from the BFF. */
export async function expireStorefrontCache(request: APIRequestContext) {
  const res = await request.get(`${STOREFRONT_URL}/api/e2e/revalidate`)
  expect(res.ok(), 'storefront cache revalidation').toBe(true)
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
