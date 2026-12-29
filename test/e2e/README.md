# E2E Test Suite

Test code here follows the rules in [AGENTS.md](AGENTS.md): read them before adding or changing a test.

Playwright tests against real production builds (not `next dev`), so ISR and cache behaviour is authentic. Two kinds of specs live here:

| Specs                                       | Run against                                                                  | Covers                                                                       |
| ------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Platform (`specs/`)                         | Storefront `:3100` (maintenance specs: `:3300`) → recording mock BFF `:3001` | Variant routing, draft preview, ISR, locales: asserts the exact BFF requests |
| Journeys (`journeys/`) and smoke (`smoke/`) | Journey stack: storefront `:3200` → fault proxy `:4100` → real BFF `:4101`   | Shopper journeys, one route check per route group, the fault proxy           |

## Setup

Node 24 (see `.nvmrc`). Once, and again after code changes:

```bash
# from test/e2e
npm run build                       # BFF + storefront build:e2e (uses apps/presentation/.env.e2e)
npx playwright install chromium     # CI: npx playwright install --with-deps chromium
npx playwright install webkit       # only for the phone-webkit project
```

## Running

```bash
# from the repo root or test/e2e
npm run e2e                                    # every project but phone-webkit, mock for every category
npm run e2e -- --project desktop               # Playwright args pass through
npm run e2e -- --project phone-webkit          # the only project on WebKit; E2E_WEBKIT=1 adds it to a plain run

# from test/e2e
npm run e2e:headed                             # visible browser
npm run e2e:ui                                 # Playwright UI mode
npm run stack                                  # the journey stack alone (reused by later runs)
npm run report                                 # open the last HTML report
npm run test-index                             # rewrite INDEX.md after changing any test or helper
```

Playwright starts everything it needs (recording mock BFF, the three storefronts, the journey stack). Locally it reuses the platform storefront and the journey stack when they already run; in CI it always starts them fresh. These ports may hold a server from an earlier run: 3100 (platform storefront), 3200 (journey storefront), 4100 (fault proxy), 4101 (BFF). These must be free, or the run fails: 3001 (recording mock BFF, always started fresh so its request log is empty), 3002 (fake CMS, opened by the global setup), 3300 (maintenance storefront, always started fresh) whenever the `maintenance` project runs, and 3400 (a storefront the stale-refresh test starts itself) whenever the `platform` project runs.

`npm run e2e` runs in two passes with one run id: every project except `faults` (and `phone-webkit`, unless asked for), then the fault specs alone (`E2E_FAULT_RUN=1`), and fails if either pass fails. A filtered run (a file, line, `--grep`, `--last-failed`) skips a pass it leaves without tests, and fails when neither pass has any. A plain `npx playwright test` skips the fault specs; run them with `E2E_FAULT_RUN=1 npx playwright test --project faults`.

### Repeatable runs

- **Run id:** each run gets one (printed at the start, `E2E_RUN_ID` to set it). Everything a test creates carries it with the worker: `uniqueEmail()` gives `e2e+<run id>-w<worker>-<label>-<n>@example.com`.
- **Mock:** global setup resets the mock before every run, also on a stack reused from an earlier run: the start script restarts the BFF, which keeps the mock's stores in memory.
- **Other integrations:** each test's cart and wishlist are emptied after it, and global teardown lists what the run could not delete: the accounts, since the BFF has no endpoint to delete a customer. Orders stay; their e-mail addresses carry the run id.

### Projects

| Project                            | Specs                 | Notes                                                                                                                   |
| ---------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `platform`, `platform-crossorigin` | `specs/`              | One worker: the mock BFF has a single shared request log                                                                |
| `maintenance`                      | `specs/maintenance/`  | Desktop Chrome in English: unprefixed pages follow the browser language. Its own storefront `:3300` in maintenance mode |
| `desktop`                          | `journeys/`, `smoke/` | Desktop Chrome; runs tests tagged `@desktop`                                                                            |
| `phone`                            | `journeys/`, `smoke/` | Pixel 7 on Chromium; runs tests tagged `@mobile`                                                                        |
| `phone-webkit`                     | `journeys/`, `smoke/` | iPhone 15 on WebKit; runs tests tagged `@mobile` that are `@smoke` or `@webkit`. Only when asked for (see below)        |
| `faults`                           | `**/*.fault.spec.ts`  | Desktop Chrome, one worker, in the second pass of `npm run e2e`: fault rules and cache expiry reach every server        |

All storefronts, the stale-refresh test's own included, run from the same `build:e2e` output and share its on-disk cache. The browser's BFF URL is baked into that build and points at the journey fault proxy, so browser-side BFF calls from the platform storefront (`:3100`) never reach the recording mock BFF (the real BFF also refuses them by CORS). Platform specs therefore assert only the BFF calls the storefront server makes.

`phone-webkit` needs a browser the other projects do not (`npx playwright install webkit`), so a plain `npm run e2e` leaves it out and runs without WebKit installed. It runs when `--project` selects it, by name or by a wildcard such as `phone*`, when it is picked in UI mode or an editor, or with `E2E_WEBKIT=1`, which CI's shop leg sets. WebKit on Linux, unlike Chromium and WebKit on macOS, refuses `Secure` cookies over `http://localhost`, and every BFF cookie is `Secure`: the fault proxy drops that attribute from what it answers WebKit. The first-load JS budget is skipped there: it is measured through Chromium's DevTools protocol.

### Integrations

A run uses the integrations the shop config installed (`config/shop/shopin.config.ts`; the committed config is mock for every category). Another integration is a config change, then setup and a new build. commercetools commerce needs its `storeKeys` or `COMMERCETOOLS_STORE_KEYS` in `.env`; without the variable, write it by hand (`commerce: { use: "commercetools", options: { storeKeys: { … } } }, auth: "commercetools"`), then:

```bash
npm run setup && npm run build   # setup from the repo root, build in test/e2e
npm run e2e
```

Each run prints which integration served each category, as the BFF reports it from `GET /bff/capabilities`. With the demo off the platform project leaves out `specs/variants/`: a shop has a single variant (`~shop`), and no visitor can choose integrations.

Credentials come from the root `.env`. Where it has none, the stack sets dummy values: commercetools then points at a dead local port and fails loudly, but Contentful's URL is fixed, so its calls still leave the machine and fail with 401. The mock calls neither.

Tests tagged `@mock-only` cover steps only the mock can serve (a reset-token inbox, a declined payment, its back office setting stock or shipping and delivering an order). On another integration they are skipped with the reason. Tests tagged `@mock-psp` pay on the mock psp's page; on another psp they are skipped with the reason. Tests tagged `@local-only` need an outside test system (Mollie test mode, a commercetools project with standalone variants); CI skips them with the reason. Tests tagged `@sign-in` sign in, register or open a sign-in or account page; in a shop without sign-in (no `auth` line in the config, `npm run use auth none`) they are skipped with the reason, and tests tagged `@no-sign-in` run there only. All of these are reported as not run where they skip.

### Against a deployed stack

Journey and smoke specs read only two URLs. Set both and no journey stack is started:

```bash
E2E_STOREFRONT_URL=https://staging.example.com E2E_BFF_URL=https://staging-bff.example.com/bff npm run e2e -- --project desktop
```

Fault specs need the local proxy and are skipped there.

Tests tagged `@places-order` place an order. A deployed stack skips them with the reason, so a run against a shop takes no orders by accident. Set `E2E_ALLOW_ORDERS=1` only against a test project: these tests order as a guest or as a new account, so their orders carry no customer group.

Journey and smoke projects send `x-synthetic-traffic: 1` on every request (`playwright.config.ts`), so their traffic is tagged in logs and spans and kept out of analytics (README, "Synthetic traffic"). An order placed by a synthetic check on a real commercetools project is flagged only when it signs in as an account of the `synthetic-checks` customer group (commercetools README, "Synthetic orders").

## Where things live

| What                                                                                                                                                | Where                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fixtures (`test`, `signedInTest`, `freshAccountTest`, `faults`, `mockInbox`, `account`, `newAccount`, `newAccountContext`, `signUpAccount`)         | `journeys/support/fixtures.ts`                                                                                                                                                                                                                                                                 |
| Adding to the cart, walking a guest to review, choosing a payment method, checkout preparation, a saved address, an earlier order, a guest's orders | `journeys/support/checkout.ts`: `addProductToCart()`, `addCartLineIn()`, `walkGuestCheckoutToReview()`, `shipToBillingAddressAndReview()`, `choosePaymentMethodAndReview()`, `prepareCheckout()`, `startPaymentThroughBff()`, `saveAddress()`, `placeOrderThroughBff()`, `ordersAfterSignIn()` |
| Run id and the run's cleanup log                                                                                                                    | `journeys/support/run.ts`                                                                                                                                                                                                                                                                      |
| Named locators and page steps (`openRoute()`, `placeOrder()`, `expectOrderConfirmation()`, …)                                                       | `journeys/support/pages.ts` (add selectors here, not in specs)                                                                                                                                                                                                                                 |
| Translated text for locators                                                                                                                        | `journeys/support/i18n.ts`: `t()` / `tPattern()` over `core/i18n`; `E2E_LOCALE=de-DE` runs in German                                                                                                                                                                                           |
| Test data per integration                                                                                                                           | `journeys/support/test-data/` (`mock.ts`, `commercetools.ts`), plus `ROUTES`, `uniqueEmail()`, `ADDRESS_LINES`, `PAYMENT_METHOD`, `OTHER_PAYMENT_METHOD`                                                                                                                                       |
| BFF calls for test setup and for reading an outcome (`listOrders()`)                                                                                | `journeys/support/bff-api.ts`                                                                                                                                                                                                                                                                  |
| Fault proxy and its control                                                                                                                         | `fault-proxy/server.ts`, `journeys/support/faults.ts`                                                                                                                                                                                                                                          |
| Stack and integration choice                                                                                                                        | `stack/start-stack.ts`, `stack/integration-choice.ts`                                                                                                                                                                                                                                          |
| Platform helpers and mock BFF fixtures                                                                                                              | `helpers/`, `fixtures.ts`, `mock-bff/`                                                                                                                                                                                                                                                         |
| CI job summary reporter                                                                                                                             | `reporters/ci-summary.ts`                                                                                                                                                                                                                                                                      |

## Writing journey specs

- Import `test` / `signedInTest` and `expect` from `journeys/support/fixtures`, never from `@playwright/test`.
- Every test starts in its own browser context with its own guest cart; consent banner and demo notice are already answered.
- `signedInTest` signs in per test as an account only its worker uses (registered and confirmed through the BFF once per worker), with its cart emptied. Signing out ends only that test's session.
- A test that changes the account (its name, addresses, password, e-mail or order history) uses `freshAccountTest`: an account of its own, so later tests of the worker still sign in to the account they expect and find nothing it left.
- A guest who signs in later (for example, to find the guest's orders in the account) uses the `newAccount` fixture: an account of its own, not signed in.
- `newAccountContext` is a second browser signed in as `newAccount`, to give that customer a cart before the test's guest signs in; a test that registers through the storefront uses `signUpAccount`'s details.
- Wait for a state (URL, count, total, visible element), never for a fixed time.
- Find test data through the storefront or the test-data file of the integration, never through ids only the mock knows.
- On the local mock stack, any browser request to an outside host fails the test.
- Fault cases go in `*.fault.spec.ts` and use the `faults` fixture: `faults.fail('cart/items', { status: 503 })`, `faults.hang('order')`, `faults.drop('')` (every connection closed unanswered), `faults.delay('cart', 2000)`. Rules are reset after each test.

## CI

The `e2e` job in `.github/workflows/ci.yml` runs on every pull request and push to `main`: builds, checks the chunk budget, installs Chromium (on the shop leg WebKit too), runs `npm run e2e` on the mock, and uploads the HTML report and traces (also on failure). Its legs: the shop config (the one that runs `phone-webkit`), the demo config (`npm run e2e:demo`), a tree with the demo removed, and the shop without sign-in (`no-auth`: `npm run use auth none`). A test that passes only on retry fails the job (`failOnFlakyTests`) and is listed as flaky in the job summary. On the shop leg it then runs Lighthouse (mobile and desktop) and uploads the reports as the `lighthouse-report` artefact.

## Performance budgets

| Check                                                                                                                                           | Command (after `npm run build` here)                                                       | Numbers and how to change them |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------ |
| Every client chunk of the build ≤ 100 kB gzipped                                                                                                | `npm run budget:chunks`                                                                    | `performance/budgets.ts`       |
| First-load JS of home, category, product, cart and the checkout review step                                                                     | `smoke/js-budget.spec.ts`, part of `npm run e2e` (shop config only)                        | `performance/budgets.ts`       |
| Lighthouse: performance score, LCP, CLS, TBT; median of three runs. Always measures the local E2E build; stops when `E2E_STOREFRONT_URL` is set | `npm run lighthouse:mobile`, `npm run lighthouse:desktop`; reports in `lighthouse-report/` | `performance/lighthouserc.cjs` |

kB is 1000 bytes; sizes are gzipped by the check itself, so the server's compression does not change them. Each measured page has its own budget, its size when the budget was set plus 15 kB, rounded up to the next 5 kB, so a page that grows by more than that fails; the target is 200 kB. Lighthouse reports but does not fail the build until `ENFORCE` in `lighthouserc.cjs` is set to `true` (the rule for when is written there). To see which modules a route loads: `npm run analyze -w @apps/presentation` (Next.js bundle analyzer).

## Why build:e2e instead of next dev

ISR caching only works in a production build. Running against `next dev` would make all ISR tests meaningless.

Built servers are **reused across local runs**. `globalSetup` calls `/api/e2e/revalidate` before each run, which hard-expires all Data Cache entries (both in-memory and on-disk) so platform specs always start cold.
