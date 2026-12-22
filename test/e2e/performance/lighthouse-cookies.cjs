/**
 * lhci's puppeteerScript (lighthouserc.cjs), run once per URL before its runs:
 * the cookies every E2E journey starts with go into the browser, so the
 * storefront reads the consent and demo notice as answered (a request header
 * alone would not reach `document.cookie`). Before the cart, the discounted
 * product goes into the basket, so the cart is measured with a line item.
 * Lighthouse keeps cookies, the cart id among them, between runs.
 */

const path = require('node:path')

if (!process[Symbol.for('ts-node.register.instance')]) {
  require('ts-node').register({
    project: path.join(__dirname, '../tsconfig.json'),
    transpileOnly: true,
  })
}
const { STOREFRONT_URL } = require('../config')
const { journeyStorageState } = require('../journeys/support/cookies')
const { t } = require('../journeys/support/i18n')
const { ROUTES } = require('../journeys/support/test-data')

const at = (route) => new URL(route, STOREFRONT_URL).href

module.exports = async (browser, { url }) => {
  await browser.setCookie(...journeyStorageState(STOREFRONT_URL).cookies)
  if (url !== at(ROUTES.cart)) {
    return
  }

  const page = await browser.newPage()
  await page.goto(at(ROUTES.discountedProduct), { waitUntil: 'load' })
  const added = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/cart/items')
  )
  await page
    .locator(
      `::-p-aria([name="${t('product.buyBox.addToBasket')}"][role="button"])`
    )
    .click()
  const response = await added
  if (!response.ok()) {
    throw new Error(`add to basket before the cart run: ${response.status()}`)
  }
  await page.close()
}
