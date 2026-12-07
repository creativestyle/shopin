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
import { escapeRegExp, LOCALE, t, tCapture, tPattern } from './i18n'
import {
  ADDRESS_LINES,
  ROUTES,
  TEST_DATA,
  type CheckoutStep,
} from './test-data'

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

/** A cart line's quantity switcher label, named after its product. */
const lineQuantityLabel = (name: string) => t('cart.item.quantityFor', { name })

export const cartPage = {
  heading: (page: Page, count: number) =>
    h1(page, t('cart.titleWithCount', { count })),
  emptyMessage: (page: Page) =>
    layout.main(page).getByText(t('cart.empty.message')),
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
  /** Every line's quantity switcher, each named after its product. */
  lineQuantities: (page: Page) =>
    layout
      .main(page)
      .getByRole('group', { name: tPattern('cart.item.quantityFor') }),
  lineQuantity: (page: Page, name: string) =>
    layout
      .main(page)
      .getByRole('group', { name: lineQuantityLabel(name), exact: true }),
  lineQuantityInput: (page: Page, name: string) =>
    cartPage.lineQuantity(page, name).getByRole('spinbutton'),
  /** The switcher's plus button, named after the quantity it sets. */
  increaseLineQuantity: (page: Page, name: string, to: number) =>
    cartPage.lineQuantity(page, name).getByRole('button', {
      name: t('common.quantitySwitcher.increaseTo', {
        label: lineQuantityLabel(name),
        value: to,
      }),
      exact: true,
    }),
  /** The switcher's minus button at quantity 1: it removes the line, once confirmed. */
  removeLine: (page: Page, name: string) =>
    cartPage.lineQuantity(page, name).getByRole('button', {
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
  /** A row of the cart's price summary by its label key, e.g. `cart.summary.discount`. */
  summaryRow: (page: Page, labelKey: string) =>
    layout.main(page).getByText(summaryRowText(labelKey)),
}

/** Text of a price summary row: its label, then an amount (captured: digits, no letters, any currency sign). */
const summaryRowText = (labelKey: string) =>
  new RegExp(`^${escapeRegExp(t(labelKey))}\\s*([^\\p{L}]*\\d[^\\p{L}]*)$`, 'u')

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

/** Opens the cart page and returns the name of its one line. */
export async function openOneLineCart(page: Page): Promise<string> {
  await openRoute(page, ROUTES.cart)
  await expect(cartPage.heading(page, 1)).toBeVisible()
  await expect(cartPage.lineQuantities(page)).toHaveCount(1)
  // Test data, not a check: the line is whichever product the test added
  const label = await cartPage.lineQuantities(page).getAttribute('aria-label')
  const name = tCapture('cart.item.quantityFor', 'name').exec(label ?? '')?.[1]
  expect(name, 'cart line name').toBeTruthy()
  return name ?? ''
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

/** Amounts of the cart page's price summary, in cents. */
export interface CartAmounts {
  subtotal: number
  discount: number
  total: number
}

/** An amount as the storefront prints it, in cents; fails on text without digits. */
function toCents(amount: string, label: string): number {
  expect(amount, label).toMatch(/\d/)
  // USD and EUR show two fraction digits, so the digits alone are the cents
  return Number(amount.replace(/\D/g, ''))
}

/** Reads the cart page's subtotal, discount (0 without its row) and total. */
export async function readCartAmounts(page: Page): Promise<CartAmounts> {
  const rowAmount = async (labelKey: string) => {
    const text = await cartPage.summaryRow(page, labelKey).textContent()
    const amount = summaryRowText(labelKey).exec(text?.trim() ?? '')?.[1]
    return toCents(amount ?? '', labelKey)
  }
  const hasDiscount =
    (await cartPage.summaryRow(page, 'cart.summary.discount').count()) > 0
  return {
    subtotal: await rowAmount('cart.summary.subtotal'),
    discount: hasDiscount ? await rowAmount('cart.summary.discount') : 0,
    total: toCents(await readSummaryTotal(layout.main(page)), 'cart total'),
  }
}

/** Checks, retrying, that the cart page's summary shows these amounts. */
export async function expectCartAmounts(page: Page, amounts: CartAmounts) {
  await expect
    .poll(() => readCartAmounts(page), { message: 'cart summary amounts' })
    .toEqual(amounts)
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
  /** A step's region, named after the step: the active one or one done above it. */
  step: (page: Page, step: CheckoutStep) =>
    page.getByRole('region', {
      name: t(`checkout.steps.${step}.title`),
      exact: true,
    }),
  /** The step being filled in; each step has one region, so `step()` finds it. */
  activeStep: (page: Page, step: CheckoutStep) =>
    checkoutPages.step(page, step),
  paymentCallbackHeading: (page: Page) =>
    h1(page, t('checkout.paymentProcessing')),
  orderAsGuest: (page: Page) =>
    page.getByRole('button', { name: t('checkout.guest.button') }),
  /** A step's button that moves on to the next step. */
  continueTo: (page: Page, step: CheckoutStep, next: CheckoutStep) =>
    checkoutPages.activeStep(page, step).getByRole('button', {
      name: t('checkout.steps.continueTo', {
        step: t(`checkout.steps.${next}.title`),
      }),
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
  /** The error toast the review step shows after a declined payment. */
  paymentFailedMessage: (page: Page) =>
    page.getByRole('alert').filter({
      has: page.getByText(t('checkout.steps.review.paymentFailure'), {
        exact: true,
      }),
    }),
  /** The cart summary beside the steps. */
  orderSummary: (page: Page) =>
    page.getByRole('region', { name: t('cart.summary.title'), exact: true }),
  /** The product links of the summary, one per cart line. */
  orderSummaryItems: (page: Page) =>
    checkoutPages.orderSummary(page).getByRole('link'),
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
  return {
    itemName,
    total: await readSummaryTotal(checkoutPages.orderSummary(page)),
  }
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
async function readOrderNumber(page: Page): Promise<string> {
  const line = orderCompletePage.orderNumber(page)
  await expect(line).toBeVisible()
  const pattern = new RegExp(
    `^${escapeRegExp(t('checkout.complete.orderNumber')).replace(
      escapeRegExp('{orderNumber}'),
      '(\\S+)'
    )}$`
  )
  // Test data, not a check: commercetools may show the order id instead of a number
  const orderNumber = pattern.exec(
    (await line.textContent())?.trim() ?? ''
  )?.[1]
  expect(orderNumber, 'order number').toBeTruthy()
  return orderNumber ?? ''
}

/** Label of an address form field; the storefront marks required ones with a trailing `*`. */
const addressFieldName = (key: string) =>
  new RegExp(`^${escapeRegExp(t(`address.form.fields.${key}`))}\\*?$`)

// Country names come from the browser's Intl in the storefront's locale, not core/i18n
const countryName = (countryCode: string) =>
  new Intl.DisplayNames([LOCALE], { type: 'region' }).of(countryCode) ??
  countryCode

const addressForm = {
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

/** Fills the address form inside `scope` with the test-data address and the e-mail. */
export async function fillAddressForm(scope: Locator, email: string) {
  const { countryCode, ...fields } = TEST_DATA.address
  for (const [key, value] of Object.entries({ ...fields, email })) {
    await addressForm.field(scope, key).fill(value)
  }
  await addressForm.country(scope).click()
  await addressForm.countryOption(scope.page(), countryCode).click()
  await expect(addressForm.country(scope)).toContainText(
    countryName(countryCode)
  )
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

/** Reads the total of the price summary inside `scope`, as shown, to compare it later. */
async function readSummaryTotal(scope: Locator): Promise<string> {
  const row = summaryTotal(scope)
  await expect(row).toBeVisible()
  // Test data, not a check: the amount depends on the product and delivery
  const amount = totalRowText().exec(
    (await row.textContent())?.trim() ?? ''
  )?.[1]
  expect(amount, 'summary total').toBeTruthy()
  return amount ?? ''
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

// The demo payment provider page is not translated
export const mockedPaymentPage = {
  payNow: (page: Page) => page.getByRole('button', { name: 'Pay Now' }),
  failPayment: (page: Page) =>
    page.getByRole('link', { name: 'Simulate Failed Payment' }),
}

/** Pays on the demo payment page and waits for the order confirmation route. */
export async function payOnMockedPaymentPage(page: Page) {
  await mockedPaymentPage.payNow(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete))
}

/** Declines the payment on the demo payment page and waits for the review step. */
export async function declineOnMockedPaymentPage(page: Page) {
  await mockedPaymentPage.failPayment(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))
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
