# AGENTS.md — E2E tests

Every Playwright test in this workspace follows the general rules below. The section
"The project's own way" says how this workspace applies them; it adds rules but never
contradicts the general ones.

<!-- Shared rules, kept verbatim from the source text. -->
<!-- prettier-ignore-start -->

# General rules for test code

Rules every Playwright test project follows, whatever its structure. They say what good test code
does, not how a project organises it: page objects, an actions/selectors/assertions split or areas
are all fine. Each project writes down its own way (section "The project's own way" below) and may add rules
there; it never contradicts these.

Words: **shared code** is whatever a project reuses between tests: blocks, page objects, actions,
helpers. A **spec** is a test file.

## 1. Selectors

- **Stable:** a selector survives a language switch, copy edits and a restyle. What is stable is the
  project's call: component classes of a shared theme, test ids, roles and labels on a single-language
  site.
- **Exactly one element:** checked when the selector is written, not found out when a test fails.
- **In shared code:** written once, under a name, never inline in a spec.
- **Never, in any project:** generated or hashed class names, a position (`nth()`, long child chains),
  XPath.

## 2. What a spec holds

- **Only the test:** the steps of its case as calls to shared code, and the checks of what the case
  expects.
- **No selectors, reusable actions or helpers defined in a spec.** The first time one is needed it
  goes into shared code, even when one test uses it so far: the next test finds it there.
- **One place for each thing:** look in the project's shared code first, and in any library it builds
  on. Reuse or extend it; never copy it.
- **Moving what a spec already holds:** whoever works on a spec moves a selector, action or helper
  defined in it into shared code, and names the move in the pull request. Only when it is clearly
  safe: the test does exactly the same afterwards, nothing else changes meaning, and nothing in the
  target clashes with it. In doubt, it stays and goes on a list for a person to decide.
- **The lowest level that fits:** code moves into the project's own shared code first. It goes into a
  library shared by several projects only when it clearly belongs to all of them, and only by that
  library's own rules.

## 3. Tests and cases

- **One test, one case.** A case has several tests only for real variants of its steps, such as
  staging and production, or a guest and a logged-in customer. A test never covers several cases; a
  flow two cases share goes into shared code, and each case gets its own test.
- **No test depends on another.** A test never relies on what another test did or left behind: an
  order, a changed address, a full cart. Each one runs alone, in any order, and when retried.
- **A shared starting point is allowed, not required.** For example, a session logged in once and
  reused by many tests (Playwright's saved `storageState`). Each project decides whether and how.

## 4. Waiting and checking

- **Wait for a state, not for time:** an element visible, a request finished, the URL changed.
- **A fixed wait** (`waitForTimeout`) is avoided, not forbidden: sometimes there is nothing to wait
  for, such as an animation or a third-party widget. It lives in shared code, never in a spec, with a
  one-line reason at the spot. Nobody adds one without trying a state first, and a new one is named in
  the pull request.
- **Checks retry on their own:** Playwright's `expect(locator)` checks, which retry until they pass or
  time out, rather than reading a value once and comparing it.
- **What every page needs** (the page ready, a cookie banner, a loader gone) lives in shared code, not
  repeated in specs.
- **Timeouts** come from the project's config. A test sets its own only with a one-line reason.

## 5. Test data

- **Not hard-coded in specs:** accounts, products, addresses, codes and URLs come from one place in
  the project, so a changed product touches one file.
- **Credentials by kind:** platform API keys (Magento, Shopware and the like) never live in files,
  only in the environment or CI variables. Logins of test accounts may live in files when the project
  allows it; committing them is avoided, not forbidden.
- **Fresh data** wherever a test creates something: a new e-mail address, a unique name, so parallel
  runs and retries do not collide.
- **On production, never submit:** no purchase, sign-up or form is sent unless the case and the
  project explicitly allow it.

## 6. Navigation

- **A plain `page.goto` is fine** when opening the page is all a step needs.
- **When more has to happen** (a cookie banner, waiting for the page, choosing a store), it goes into
  shared code named for what it does, such as `openAndAcceptCookies()`, not into something called
  `goto`.
- **Never replace or wrap `page.goto` itself,** for example in a fixture that also accepts the banner.
  Code that calls it would get more than it asked for: a measurement of the server's first response
  would then wait for a banner on every run, or fail when none comes.

## 7. Spec files: titles, tags, annotations

What every test exposes through Playwright's own metadata, so runs, reports and the test-case tool
see the same thing. It says nothing about how the project organises its code.

**Title**

- With a case: `<case ID>: <case title copied exactly from the test-case tool>`, for example
  `'C1136163: Add a product to the Cart'`. The ID starts the title, so it can be matched with
  `/^(C\d+): /`; the rest is not split on `:`, because case titles contain colons.
- Without a case: a plain, descriptive title. When a case is created later, its ID goes in front.

**Tags** go in the test's details, never in the title. A describe carries its tags the same way.

<!-- prettier-ignore -->
```ts
test.describe('Cart', { tag: '@cart' }, () => {
  test('C1136163: Add a product to the Cart', { tag: ['@desktop', '@mobile', '@priority-high', '@smoke', '@unverified'] }, async ({ page }) => {
    // the case's steps, as calls to shared code
  })
})
```

- **Device:** `@desktop`, `@mobile`, from the case's devices. A case with no device gets `@desktop
@no-device-set`.
- **Priority:** `@priority-critical`, `@priority-high`, `@priority-medium`, `@priority-low`,
  `@priority-none`, from the case's priority.
- Without a case, a person sets the device and priority tags; they mean the same.
- **`@unverified`:** on every new test, with or without a case, until someone has watched it run and
  confirmed it does what its case (or its title and steps) says. It is removed in its own pull request.
- **Run and selection:** `@smoke`, `@full-regression` and the project's own tags (`@slow`, an area
  such as `@checkout`) choose what a run takes; CI selects by them. A person sets them; no tool drops
  them.

**Annotations**

- The case version the test was written or last checked against, when the test-case tool has
  versions (TestRail: `{ type: 'testrail_case_version', description: '<version>' }`), so a changed
  case shows.
- `issue`: the URL of a known defect the test runs into.

**Done:** a test is done after repeated green runs (3 to 5), with every retry reported, and a re-read
of the case to confirm the test does what it says.

## The project's own way

Each project, or the platform library it builds on, says in one place (its `AGENTS.md`, or its
README) how it follows these rules:

- how its shared code is split and where it lives;
- which selectors it prefers, and why;
- how tests get their starting point (fixtures, setup steps, a saved session);
- where its test data lives, and what a test may create where.
<!-- prettier-ignore-end -->

## This workspace's own way

Running the suite, the stack, projects and integrations: see [README.md](README.md).

Two suites live here:

- **Journeys and smoke** (`journeys/`, `smoke/`): shopper journeys and one check per route group,
  black-box against the journey stack (storefront → fault proxy → real BFF). They follow every rule
  above.
- **Platform** (`specs/`): variant routing, draft preview, ISR and locales against the recording mock
  BFF. Predates these rules; see "Open deviations" below.

### Every test change starts and ends with INDEX.md

[INDEX.md](INDEX.md) lists every test of both suites by title, and every helper, fixture and
locator group they share, file-private ones included, with each one's first doc-comment paragraph.

1. **Before** writing, changing, moving or deleting any test or helper here, read INDEX.md, then the
   specs of the area and the helpers the change needs.
2. **While** changing:
   - A case an existing test covers gets no second test; the existing test is extended.
   - A step, check or read that a helper already does is reused or extended, never written again
     under another name. This holds inside a file too: a file-private helper in `pages.ts` is listed
     in the index as well, and is reused like an exported one.
   - When two helpers turn out to do the same, they are merged in the pull request that finds them,
     and the move is named there (section 2).
   - A new helper gets a doc comment: its first paragraph is the helper's line in the index.
3. **After** changing, run `npm run test-index` and commit the updated INDEX.md with the change. Check
   its diff lists what the change added and drops what it removed. INDEX.md is generated, never edited
   by hand; CI's `npm run lint` fails while it is out of date (locally `npm run lint -w @test/e2e`).

### Shared code

Journey shared code lives in `journeys/support/`. Specs import from it and define nothing of their own.

| File          | Holds                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fixtures.ts` | `test`, `signedInTest`, `freshAccountTest`, `expect`; `faults`, `mockInbox`, `account`, `newAccount`, `newAccountContext`, `otherDeviceContext`, `signUpAccount` fixtures; tag, outside-request, cleanup guards                                                                                                                                                                                             |
| `pages.ts`    | Named locators grouped by page area (`layout`, `productList`, …) and page steps such as `openRoute()`, `placeOrder()`, `expectOrderConfirmation()`                                                                                                                                                                                                                                                          |
| `i18n.ts`     | `t()` / `tPattern()` / `tCapture()` over `core/i18n`, `LOCALE` (from `E2E_LOCALE`), `OTHER_LOCALE` (where a language switch goes), `localePath()`, `linkPath()`; `t()` and `localePath()` take another locale                                                                                                                                                                                               |
| `test-data/`  | One file per integration (`mock.ts`, `commercetools.ts`), plus `ROUTES` (`ROUTES.otherLocale`: pages of `OTHER_LOCALE`), `OTHER_TEST_DATA`, `BFF_ROUTES`, `ADDRESS_LINES`, `PAYMENT_METHOD`, `OTHER_PAYMENT_METHOD`, `uniqueEmail()`                                                                                                                                                                        |
| `checkout.ts` | `addProductToCart()`, `addCartLineIn()`, `walkGuestCheckoutToReview()`, `orderAsGuestToShipping()`, `shipToBillingAddressAndReview()`, `shipToTwoAddressesAndContinueToPayment()`, `choosePaymentMethodAndReview()`, `ordersAfterSignIn()`; through the BFF: `prepareCheckout()`, `startPaymentThroughBff()`, `saveAddress()`, `placeOrderThroughBff()`, `placeSplitOrderThroughBff()`, `setProductStock()` |
| `run.ts`      | The run id and the log of what the run created, for its cleanup report                                                                                                                                                                                                                                                                                                                                      |
| `bff-api.ts`  | BFF calls for setting up state a test does not walk through itself (CSRF, a demo selection, language, the mock's back office: stock, shipping, delivery), and BFF reads that check an outcome (`listOrders()`, the guest cart cookie, a correlation id)                                                                                                                                                     |
| `faults.ts`   | The fault proxy's control: `fail()`, `hang()`, `drop()`, `delay()`, `list()`, `reset()`                                                                                                                                                                                                                                                                                                                     |
| `cookies.ts`  | The cookies every context starts with (consent, demo notice, data source)                                                                                                                                                                                                                                                                                                                                   |
| `a11y.ts`     | `expectNoAccessibilityViolations()` (axe, WCAG 2.2 A and AA); `EXCLUDED_RULES`, `EXCLUDED_ELEMENTS`: the one list of what the check leaves out, each with its reason                                                                                                                                                                                                                                        |

Platform shared code is `helpers/`, `fixtures.ts` and `mock-bff/fixtures.ts`.

Both suites attach the errors the browser logs to the test's report as `console errors`, and never fail
a test for them (`console-errors.ts`). The CI job summary lists each error's first line with the number
of tests that logged it (`reporters/ci-summary.ts`).

### Selectors

The storefront runs in English and German, so a selector never contains English copy:

- **Roles with translated names:** `getByRole(role, { name: t('<core/i18n key>') })`. `t()` reads the
  same `core/i18n/<locale>.json` the storefront renders, so copy edits and a language switch do not
  break a selector, and a restyle does not touch roles. `tPattern()` builds a pattern when part of the
  text is dynamic.
- **Text from outside `core/i18n`** (product names, delivery methods) comes from the integration's
  test-data file, per locale. Payment labels sit in `test-data/index.ts` (`PAYMENT_METHOD`,
  `OTHER_PAYMENT_METHOD`), because the mock psp is the only payment integration.
- **Ids and attributes** only where no role and name identify the element, with a comment when the
  reason is not obvious. No `data-testid` so far; if one is needed, it is added to the app component
  and used through a named locator.
- **Never** Tailwind utility classes or positions (`first()`, `nth()`, `last()`). When several
  elements match, scope the locator (`layout.main(page)`, a dialog, a region) or check a count instead
  of picking one.
- **Proof:** `E2E_LOCALE=de-DE npm run e2e` runs the same specs in German.

### Starting point

- Every test runs in a fresh browser context: a new guest session with an empty cart and wishlist.
- The consent banner and the demo notice are answered through the context's cookies, and the
  data-source cookie selects the run's integration; no test opens or closes them.
- `signedInTest` signs in per test as an account only its worker uses (registered and confirmed
  through the BFF once per worker), with the customer's cart emptied before each test. A test that
  signs out ends only its own session.
- A test that changes the account (its name, addresses, password, e-mail or order history), or
  otherwise ends its access, uses `freshAccountTest`: an account of its own, so the worker's later
  tests still sign in to the account they expect and find nothing it left.
- A guest who signs in later uses the `newAccount` fixture: an account of its own, registered and
  confirmed through the BFF but not signed in.
- When that account needs state of its own first (a cart line), `newAccountContext` is a second
  browser signed in as `newAccount`, cleaned up like the test's own. A test that registers through
  the storefront takes the details from `signUpAccount`.
- A step on another device (signing in elsewhere) uses `otherDeviceContext`: a second browser on
  the project's device with a fresh guest session, cleaned up like the test's own.
- A test builds any other state itself, through page steps or `bff-api.ts`.

### Test data

- `journeys/support/test-data/` is the one place for routes, categories, filters, named products,
  search terms, CMS pages, addresses and delivery methods, one file per integration. A test whose
  data an integration cannot offer (no CMS page, no product without a discount) is skipped with the
  reason. Specs find products and orders through the storefront, never through ids only the mock
  knows.
- Credentials come only from the root `.env` or CI variables.
- Everything a test creates carries the run id and worker: e-mail addresses come from
  `uniqueEmail()` (`e2e+<run id>-w<worker>-<label>-<n>@example.com`), never written by hand.
- On the mock, global setup resets the stores before every run. On another integration, the
  `runDataCleanup` fixture empties each test's cart and wishlist, and global teardown lists what it
  could not delete (accounts: the BFF cannot delete a customer). Never point a run that submits
  orders at production.

### Tags, projects and waits

- **Device tags pick the project:** `desktop` runs tests tagged `@desktop`, `phone` runs `@mobile`. A
  journey that must work on both carries both.
- **`@webkit`:** a `@mobile` journey the `phone-webkit` project runs too, on an iPhone's WebKit, besides
  every `@mobile` test tagged `@smoke`. Without `@mobile` the test fails. The project runs only when
  asked for: see README.md, "Projects".
- **Areas:** `@smoke`, and per journey area (`@cart`, `@checkout`, …) on the describe.
- **`@mock-only`:** a step only the mock can serve (a reset-token inbox, a declined payment, its back office setting stock or shipping and delivering an order). On
  another integration the test is skipped with the reason, so the report lists it as not run.
- **`@mock-psp`:** a test that pays on the mock psp's page. On another psp (or none) it is skipped
  with the reason, the same way.
- **`@local-only`:** a step that needs an outside test system (Mollie test mode, a commercetools
  project with standalone variants). CI skips it with the reason, so the report lists it as not run.
- **`@sign-in`:** a test that signs in, registers, or opens a sign-in, sign-up, password or account
  page. In a shop without sign-in (no `auth` line in the config) it is skipped with the reason. A
  test that uses an account fixture (`signedInTest`, `freshAccountTest`, `newAccount`,
  `signUpAccount`, `mockInbox`) fails without this tag, on every config. **`@no-sign-in`:** a test
  of what a shop without sign-in shows; skipped with the reason where the shop has sign-in.
- **Fault cases** live in `*.fault.spec.ts` and use the `faults` fixture; they run in the `faults`
  project, in the second pass of `npm run e2e`, alone. They are `@desktop` only: a rule reaches every
  test on the stack, so they cannot run in the phone project beside others.
- **Timeouts** come from `playwright.config.ts`. **Fixed waits:** one in the journey suite,
  `sendsNoBffRequest()` in `pages.ts`, which watches for a request that must not come.
- **Known defects:** `test.fail(true, '<reason>')` plus an `issue` annotation once the defect has a URL.

### Open deviations (platform suite)

Found when these rules were adopted. They are left for a person to decide (section 2):

- Locators are written inline in all 9 specs instead of shared code.
- Paths are passed straight to `page.goto` in 7 specs instead of coming from one data file.
- 6 position-based locators (`first()`, `nth()`, `last()`) in specs.
- No test has device, priority or `@unverified` tags.
