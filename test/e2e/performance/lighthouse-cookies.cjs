/**
 * lhci's puppeteerScript (lighthouserc.cjs): before each run, the cookies every
 * E2E journey starts with go into the browser, so the storefront reads the
 * consent and demo notice as answered (a request header alone would not reach
 * `document.cookie`). Lighthouse keeps cookies between runs.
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

module.exports = (browser) =>
  browser.setCookie(...journeyStorageState(STOREFRONT_URL).cookies)
