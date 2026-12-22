/**
 * Lighthouse CI on the E2E production build (mock data, the journey stack):
 * home, a category, a product and the cart with a line, three runs each, each
 * metric judged on its own median of the three runs. `LH_FORM=mobile|desktop`
 * picks the settings:
 * `npm run lighthouse:mobile -w @test/e2e` (or `:desktop`), after `npm run build -w @test/e2e`.
 * HTML and JSON reports land in test/e2e/lighthouse-report/<form>.
 *
 * Measured as a returning visitor: the consent banner and demo notice are
 * answered with the same cookies as the E2E journeys (lighthouse-cookies.cjs),
 * so neither is the LCP element.
 *
 * Thresholds and how to change them: edit THRESHOLDS below and say why in the
 * pull request. While ENFORCE is false the scores are reported but never fail
 * the build. Set it to true once ten runs in a row on main stay within 5 points
 * of each other for each page (compare the reports of the last ten main runs)
 * and every page meets the thresholds. Today's runs miss them on mobile TBT (all
 * four pages), mobile LCP (home, category, product) and the cart's CLS (0.40
 * mobile, 0.14 desktop: the footer moves when the cart lines render on the
 * client), so ENFORCE waits for those fixes too. The job log lists every
 * assertion's value, passed or not.
 */

const path = require('node:path')

if (!process[Symbol.for('ts-node.register.instance')]) {
  require('ts-node').register({
    project: path.join(__dirname, '../tsconfig.json'),
    transpileOnly: true,
  })
}
const { chromium } = require('@playwright/test')
const { STOREFRONT_URL } = require('../config')
const { ROUTES } = require('../journeys/support/test-data')

const ENFORCE = false

const THRESHOLDS = {
  // Performance score, 0 to 1
  minPerformance: { mobile: 0.75, desktop: 0.9 },
  lcpMs: 2500,
  // Fails at 0.1 or more
  clsBelow: 0.1,
  // Total Blocking Time, the lab stand-in for INP
  tbtMs: 200,
}

const form = process.env.LH_FORM
if (form !== 'mobile' && form !== 'desktop') {
  throw new Error(`LH_FORM must be mobile or desktop, got ${form}`)
}
// config.ts would point the measured URLs, and the cart line, at that shop
if (process.env.E2E_STOREFRONT_URL !== undefined) {
  throw new Error(
    'Lighthouse measures only the local E2E build: unset E2E_STOREFRONT_URL and run it again'
  )
}
const level = ENFORCE ? 'error' : 'warn'
const median = (options) => [level, { ...options, aggregationMethod: 'median' }]

module.exports = {
  ci: {
    collect: {
      startServerCommand: 'npm run stack',
      startServerReadyPattern: 'Stack ready',
      // Above the stack's own two 120 s readiness waits, so its error is the one shown
      startServerReadyTimeout: 300_000,
      url: [
        ROUTES.home,
        ROUTES.category,
        ROUTES.discountedProduct,
        ROUTES.cart,
      ].map((route) => new URL(route, STOREFRONT_URL).href),
      numberOfRuns: 3,
      // The Chromium the E2E suite installs
      chromePath: chromium.executablePath(),
      // lhci joins this onto the working directory (test/e2e), even an absolute path
      puppeteerScript: 'performance/lighthouse-cookies.cjs',
      puppeteerLaunchOptions: { args: ['--no-sandbox'] },
      settings: form === 'desktop' ? { preset: 'desktop' } : {},
    },
    assert: {
      includePassedAssertions: true,
      assertions: {
        'categories:performance': median({
          minScore: THRESHOLDS.minPerformance[form],
        }),
        'largest-contentful-paint': median({
          maxNumericValue: THRESHOLDS.lcpMs,
        }),
        // maxNumericValue allows equal values: just below the limit
        'cumulative-layout-shift': median({
          maxNumericValue: THRESHOLDS.clsBelow - 0.0001,
        }),
        'total-blocking-time': median({ maxNumericValue: THRESHOLDS.tbtMs }),
      },
    },
    upload: {
      target: 'filesystem',
      outputDir: path.join(__dirname, '../lighthouse-report', form),
    },
  },
}
