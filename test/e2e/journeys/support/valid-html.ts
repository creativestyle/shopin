/**
 * The HTML check: the main pages against the HTML standard, as the server sends them. Its list of what it leaves out
 * is the one place for that.
 */

import { expect, type Page } from '@playwright/test'
import { HtmlValidate } from 'html-validate'
import { addProductToCart, openBillingStepAsGuest } from './checkout'
import { cartPage, checkoutPages, findProductUrl, openRoute } from './pages'
import { ROUTES } from './test-data'

/** The pages the HTML check covers, each opened the way a shopper reaches it. */
export const CHECKED_PAGES: Record<string, (page: Page) => Promise<void>> = {
  'home': (page) => openRoute(page, ROUTES.home),
  'category page': (page) => openRoute(page, ROUTES.category),
  'product page': async (page) => openRoute(page, await findProductUrl(page)),
  'cart with a line': async (page) => {
    await addProductToCart(page)
    await openRoute(page, ROUTES.cart)
    await expect(cartPage.heading(page, 1)).toBeVisible()
  },
  'billing step': async (page) => {
    await openBillingStepAsGuest(page)
    await expect(checkoutPages.activeStep(page, 'billing')).toBeVisible()
  },
  'sign-in page': (page) => openRoute(page, ROUTES.signIn),
}

/** Every validator rule the HTML check turns off, with the reason. */
export const HTML_RULES_OFF: Record<string, string> = {}

/**
 * The HTML check asks as a bot Next.js serves blocking metadata to. For browsers Next.js streams `generateMetadata`'s
 * tags (a `<title>` too) into `<body>` once they resolve, by design (Next.js docs, generateMetadata: "Streaming
 * metadata"); the rest of the document is the same.
 */
export const HTML_LIMITED_BOT_UA = 'Twitterbot/1.0'

/** Pages the HTML check reads from the browser instead of the server, with the reason. */
export const HTML_FROM_BROWSER: Record<string, string> = {
  'cart with a line':
    'the cart renders its lines in the browser; the server sends a loading spinner',
}

const htmlValidate = new HtmlValidate({
  extends: ['html-validate:standard'],
  rules: Object.fromEntries(
    Object.keys(HTML_RULES_OFF).map((id) => [id, 'off'])
  ),
})

/** Checks the HTML of the page `name` against the HTML standard: as the server sends it for the page's URL, with the page's cookies, or as the browser shows it for the pages in HTML_FROM_BROWSER. */
export async function expectValidHtml(page: Page, name: string) {
  const { results } = await htmlValidate.validateString(
    name in HTML_FROM_BROWSER ? await page.content() : await serverHtml(page)
  )
  const errors = results.flatMap(({ messages }) =>
    messages.map(
      ({ ruleId, message, line, column }) =>
        `${ruleId} (${line}:${column}): ${message}`
    )
  )
  expect(errors, `HTML errors on ${page.url()}`).toEqual([])
}

/** The HTML the server sends for the page's URL, with the page's cookies. */
async function serverHtml(page: Page) {
  const response = await page.request.get(page.url(), {
    headers: { 'user-agent': HTML_LIMITED_BOT_UA },
  })
  expect(response.ok(), `status of ${page.url()}`).toBe(true)
  return response.text()
}
