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
import type { Account } from './fixtures'
import { escapeRegExp, LOCALE, t, tCapture, tPattern } from './i18n'
import {
  ADDRESS_LINES,
  addressLines,
  ROUTES,
  TEST_DATA,
  type Address,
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
  emptyMessage: (page: Page) =>
    layout.main(page).getByText(t('cart.empty.message')),
  checkout: (page: Page) =>
    layout
      .main(page)
      .getByRole('link', { name: t('cart.checkout'), exact: true }),
  /** The cart lines, one quantity switcher each, named after the product. */
  lines: (page: Page) =>
    layout
      .main(page)
      .getByRole('group', { name: tPattern('cart.item.quantityFor') }),
  line: (page: Page, name: string) =>
    layout.main(page).getByRole('group', {
      name: t('cart.item.quantityFor', { name }),
      exact: true,
    }),
  lineQuantity: (page: Page, name: string) =>
    cartPage.line(page, name).getByRole('spinbutton'),
}

const cartLineName = tCapture('cart.item.quantityFor', 'name')

/** Opens the cart, checks it has `count` lines and returns their product names, as the cart shows them. */
export async function readCartLineNames(
  page: Page,
  count: number
): Promise<string[]> {
  await openRoute(page, ROUTES.cart)
  await expect(cartPage.lines(page)).toHaveCount(count)
  // Test data, not a check: line names depend on the integration
  const labels = await cartPage
    .lines(page)
    .evaluateAll((groups) =>
      groups.map((group) => group.getAttribute('aria-label') ?? '')
    )
  return labels.map((label) => cartLineName.exec(label)?.[1] ?? '')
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
  resetPasswordButton: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.resetPassword.submitButton'),
      exact: true,
    }),
}

/** Fills and sends the sign-up form, then follows the e-mail confirmation to sign-in. */
export async function registerAndConfirm(page: Page, account: Account) {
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

  await authPages.confirmEmail(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.signIn))
  await expect(authPages.emailVerified(page)).toBeVisible()
}

/** Fills and sends the sign-in form and waits for the account overview it leads to. */
export async function signInAs(page: Page, account: Account) {
  await authPages.field(page, 'account.signIn.emailLabel').fill(account.email)
  await authPages
    .field(page, 'account.signIn.passwordLabel')
    .fill(account.password)
  await authPages.signInButton(page).click()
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

/** Sends the forgot-password form for `email` and waits for the page saying a link is on its way. */
export async function requestPasswordReset(page: Page, email: string) {
  await openRoute(page, ROUTES.forgotPassword)
  await authPages.field(page, 'account.forgotPassword.emailLabel').fill(email)
  await authPages.sendResetLinkButton(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.forgotPasswordSuccess))
}

/** Checks the forgot-password success page: the same words whether or not the address has an account. */
export async function expectResetLinkMessage(page: Page) {
  await expect(authSubpages.forgotPasswordSuccess(page)).toBeVisible()
  await expect(
    authSubpages.forgotPasswordSuccessDescription(page)
  ).toBeVisible()
}

/** Opens a password reset link, sets `password` and waits for sign-in to confirm the reset. */
export async function resetPasswordThroughLink(
  page: Page,
  token: string,
  password: string
) {
  await openRoute(page, ROUTES.resetPasswordLink(token))
  for (const key of ['newPasswordLabel', 'confirmPasswordLabel']) {
    await authPages.field(page, `account.resetPassword.${key}`).fill(password)
  }
  await authPages.resetPasswordButton(page).click()
  await expect(page).toHaveURL(atPath(ROUTES.signIn))
  await expect(authPages.passwordReset(page)).toBeVisible()
}

export const accountPages = {
  overviewHeading: (page: Page) =>
    h1(page, tPattern('account.myAccount.overviewWelcomeMessage')),
  ordersHeading: (page: Page) => h1(page, t('account.myAccount.ordersLabel')),
  logout: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.myAccount.logout'),
      exact: true,
    }),
  myDataHeading: (page: Page) => h1(page, t('account.myAccount.myDataLabel')),
  /** The submit button of My Data's password tab. */
  changePassword: (page: Page) =>
    layout.main(page).getByRole('button', {
      name: t('account.myAccount.changePassword.submitButtonLabel'),
      exact: true,
    }),
  /** The selected tab of My Data: personalDataLabel, addressesLabel or changePasswordLabel. */
  myDataTab: (page: Page, labelKey: string) =>
    page.getByRole('tab', {
      name: t(`account.myAccount.${labelKey}`),
      selected: true,
    }),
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
  /** The card's confirmation of a delete. */
  confirmDelete: (page: Page, address: Address) =>
    addressBook
      .card(page, address)
      .getByRole('alertdialog')
      .getByRole('button', {
        name: t('account.myAccount.addresses.delete'),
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

/** Makes a saved address the default shipping and billing address from its card, one after the other. */
export async function makeDefaultAddress(page: Page, address: Address) {
  for (const kind of ['Shipping', 'Billing'] as const) {
    await addressBook.setDefault(page, address, kind).click()
    // commercetools rejects a second customer update sent before the first is answered
    await expect(addressBook.isDefault(page, address, kind)).toBeVisible()
  }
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

/** Changes the password on My Data's password tab; the storefront then signs the customer out to sign-in. */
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

/** Label of a form field; the storefront marks required ones with a trailing `*`. */
const fieldName = (labelKey: string) =>
  new RegExp(`^${escapeRegExp(t(labelKey))}\\*?$`)

const addressFieldName = (key: string) =>
  fieldName(`address.form.fields.${key}`)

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

/** Fills these text fields of the address form inside `scope`, by their keys under `address.form.fields`. */
export async function fillAddressFields(
  scope: Locator,
  fields: Record<string, string>
) {
  for (const [key, value] of Object.entries(fields)) {
    await addressForm.field(scope, key).fill(value)
  }
}

/** Fills the address form inside `scope` with the test-data address and the e-mail. */
export async function fillAddressForm(scope: Locator, email: string) {
  const { countryCode, ...fields } = TEST_DATA.address
  await fillAddressFields(scope, { ...fields, email })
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

/** Reads the total the checkout summary shows, to compare it with the order's later. */
async function readSummaryTotal(page: Page): Promise<string> {
  const row = summaryTotal(checkoutPages.orderSummary(page))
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
  forgotPasswordSuccessDescription: (page: Page) =>
    page.getByText(t('account.forgotPassword.successDescription')),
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

/** Opens the test-data category and returns the product pages of `count` products it lists, no two sharing a name. */
export async function findProductUrls(
  page: Page,
  count: number
): Promise<string[]> {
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
  // Cart lines are told apart by name, so no two picks may share one
  const picked: { name: string; href: string }[] = []
  for (const { label, href } of tileLinks) {
    const name = productLinkLabel.exec(label)?.[1] ?? ''
    const path = href.split('?')[0]
    if (
      picked.length < count &&
      picked.every(
        (other) => other.name !== name && other.href.split('?')[0] !== path
      )
    ) {
      picked.push({ name, href })
    }
  }
  expect(
    picked.length,
    `${count} products with different names among ${tileLinks.map(({ label }) => label).join(', ')}`
  ).toBe(count)
  for (const { href } of picked) {
    expect(href, 'product tile link').toMatch(/\/p\/.+variantId=/)
  }
  return picked.map(({ href }) => href)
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
