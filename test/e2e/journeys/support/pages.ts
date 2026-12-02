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
  pagination: (page: Page) =>
    layout.main(page).getByRole('navigation', {
      name: t('pagination.ariaLabel'),
      exact: true,
    }),
}

const productLinkLabel = tCapture('productCard.linkAriaLabel', 'name')
const PRODUCT_HREF = /\/p\/[^/?#]+/

/** A product name used once among the links and containing `containing` (any case), to open it by name. */
export async function readUniqueProductName(
  links: Locator,
  containing = ''
): Promise<string> {
  await expect(links).not.toHaveCount(0)
  // Test data, not a check: any product the list shows will do
  const labels = await links.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('aria-label') ?? '')
  )
  const names = labels.map((label) => productLinkLabel.exec(label)?.[1] ?? '')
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
  sortBy: (page: Page) =>
    page.getByRole('combobox', { name: t('productCollection.topbar.sortBy') }),
}

export const productPage = {
  buyBox: (page: Page) =>
    page.getByRole('complementary').filter({
      has: page.getByRole('button', { name: t('product.buyBox.addToBasket') }),
    }),
  addToBasket: (page: Page) =>
    productPage
      .buyBox(page)
      .getByRole('button', { name: t('product.buyBox.addToBasket') }),
}

/** The header search: a bar on desktop, an icon button on the phone; both open the same dialog. */
export const searchPopup = {
  opener: (page: Page) =>
    layout
      .header(page)
      .getByRole('button', {
        name: t('common.searchPlaceholder'),
        exact: true,
      })
      .or(
        layout
          .header(page)
          .getByRole('button', { name: t('userMenu.search'), exact: true })
      ),
  dialog: (page: Page) =>
    page.getByRole('dialog', { name: t('common.searchPlaceholder') }),
  input: (page: Page) =>
    searchPopup
      .dialog(page)
      .getByRole('textbox', { name: t('common.searchPlaceholder') }),
  /** The search-word suggestions, each a button named by its word. */
  words: (page: Page) =>
    searchPopup
      .dialog(page)
      .getByRole('list', { name: t('common.suggestions') })
      .getByRole('button'),
  word: (page: Page, word: string) =>
    searchPopup
      .dialog(page)
      .getByRole('list', { name: t('common.suggestions') })
      .getByRole('button', { name: word, exact: true }),
  /** The product suggestions, links to the product pages. */
  products: (page: Page) =>
    searchPopup
      .dialog(page)
      .getByRole('link', { name: tPattern('productCard.linkAriaLabel') }),
  product: (page: Page, name: string) =>
    searchPopup.dialog(page).getByRole('link', {
      name: t('productCard.linkAriaLabel', { name }),
      exact: true,
    }),
}

/** Opens the header search. */
export async function openSearch(page: Page) {
  await searchPopup.opener(page).click()
  await expect(searchPopup.dialog(page)).toBeVisible()
}

/** Types into the open search key by key, as a shopper does. */
export async function typeInSearch(page: Page, text: string) {
  await searchPopup.input(page).pressSequentially(text)
}

/** Types a term into the open search and submits it with Enter. */
export async function submitSearch(page: Page, term: string) {
  await searchPopup.input(page).fill(term)
  await searchPopup.input(page).press('Enter')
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

/** Checks the open search suggests exactly these products. */
export async function expectSearchProducts(page: Page, names: string[]) {
  await expect(searchPopup.products(page)).toHaveCount(names.length)
  for (const name of new Set(names)) {
    await expect(searchPopup.product(page, name)).toHaveCount(
      names.filter((candidate) => candidate === name).length
    )
  }
}

/** The search page's heading: the term and, once the search answered, its result count. */
const searchHeading = (term: string) =>
  new RegExp(
    `^${escapeRegExp(t('searchResults.titlePrefix'))}\\s*“${escapeRegExp(
      term
    )}”\\s*\\((\\d+) ${escapeRegExp(t('searchResults.articles'))}\\)$`
  )

export const searchPage = {
  heading: (page: Page) => h1(page, startsWith(t('searchResults.titlePrefix'))),
  resultHeading: (page: Page, term: string) => h1(page, searchHeading(term)),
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
  heading: (page: Page) => h1(page, t('notFound.title')),
}

/** Texts of the page's level-1 headings, to recognise the page again later. */
export async function readPageHeadings(page: Page): Promise<string[]> {
  await expect(layout.pageHeadings(page)).not.toHaveCount(0)
  // Test data, not a check: the home headings come from the CMS
  return layout.pageHeadings(page).allTextContents()
}

/** Checks the shopper is on the home page showing these headings, not a not-found page. */
export async function expectHomePage(page: Page, headings: string[]) {
  await expect(page).toHaveURL(atPath(ROUTES.home))
  await expect(layout.pageHeadings(page)).toHaveText(headings)
  await expect(notFoundPage.heading(page)).toBeHidden()
}

/** Reads the result count from the search page's heading. */
export async function readSearchResultCount(
  page: Page,
  term: string
): Promise<number> {
  const heading = searchPage.resultHeading(page, term)
  await expect(heading).toBeVisible()
  // Test data, not a check: the count depends on the catalog
  const count = searchHeading(term).exec(
    (await heading.textContent())?.trim() ?? ''
  )?.[1]
  expect(count, 'search result count').toMatch(/^\d+$/)
  return Number(count)
}

export const cartPage = {
  heading: (page: Page, count: number) =>
    h1(page, t('cart.titleWithCount', { count })),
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
