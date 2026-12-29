/**
 * Fixtures for journey and smoke specs. Import `test`, `signedInTest`,
 * `freshAccountTest` and `expect` from here, never from @playwright/test.
 *
 * - Every test runs in a fresh browser context (own cookies, own guest cart).
 * - `@mock-only` tests are skipped with a reason when the run uses another
 *   integration, `@mock-psp` tests (they pay on the mock psp's page) when it
 *   uses another psp; `@local-only` tests (they need an outside test system) are
 *   skipped with a reason in CI; `@places-order` tests are skipped with a reason
 *   on a deployed stack unless E2E_ALLOW_ORDERS=1. `@sign-in` tests (they sign
 *   in, register or open a sign-in or account page) are skipped with a reason in
 *   a shop without sign-in (no auth line in its config), `@no-sign-in` tests in
 *   a shop with sign-in. All are reported as not run.
 * - A test that uses an account fixture without `@sign-in` fails, on every config.
 * - A `@webkit` test without `@mobile` fails: the phone-webkit project would leave it out.
 * - On the local mock stack, any browser request to an outside host fails the test.
 * - Errors the browser logs are attached to the test's report, for its own
 *   context and for a second browser (console-errors.ts).
 * - `faults` drives the fault proxy and resets it after the test.
 * - `mockInbox` reads the mail mock auth keeps; skipped on a deployed stack.
 * - `newAccount` registers an account the test signs in to itself.
 * - `signedInTest` signs in (per test) as an account only its worker uses, with
 *   an empty cart. `freshAccountTest` signs in as an account of its own, for
 *   tests that change the account: its name, addresses, password, e-mail or
 *   order history.
 * - `newAccountContext` is a second browser signed in as `newAccount`;
 *   `otherDeviceContext` a second browser with a fresh guest session, as
 *   another device; `signUpAccount` holds the details of an account a test
 *   registers itself.
 * - On another integration, each test's cart and wishlist are emptied after it
 *   and every account is logged for the run's cleanup report.
 */

import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type TestInfo,
} from '@playwright/test'
import {
  BFF_URL,
  STOREFRONT_URL,
  SYNTHETIC_TRAFFIC_HEADERS,
  USES_EXTERNAL_STACK,
} from '../../config'
import {
  collectConsoleErrors,
  contextWithConsoleErrors,
} from '../../console-errors'
import {
  isMockRun,
  resolveIntegrations,
  signsIn,
} from '../../stack/integration-choice'
import {
  bffApi,
  emptyCart,
  emptyWishlist,
  readPasswordResetToken,
  signInThroughBff,
} from './bff-api'
import { journeyStorageState } from './cookies'
import { faultProxy, type FaultProxy } from './faults'
import { LOCALE, OTHER_LOCALE } from './i18n'
import { logCreated } from './run'
import { newPassword, uniqueEmail } from './test-data'

const INTEGRATIONS = resolveIntegrations()

export const MOCK_ONLY_TAG = '@mock-only'
export const MOCK_PSP_TAG = '@mock-psp'
export const LOCAL_ONLY_TAG = '@local-only'
export const PLACES_ORDER_TAG = '@places-order'
export const SIGN_IN_TAG = '@sign-in'
export const NO_SIGN_IN_TAG = '@no-sign-in'
export const WEBKIT_TAG = '@webkit'
export const MOBILE_TAG = '@mobile'

/** Whether the run's shop offers sign-in: its config has an auth line. */
export const SIGNS_IN = signsIn(INTEGRATIONS)

/** Why a `@mock-psp` test is skipped on this psp; none on the mock psp. */
export const mockPspSkip = (tags: string[], psp: string | undefined) =>
  tags.includes(MOCK_PSP_TAG) && psp !== 'mock'
    ? `mock-psp: not run on psp ${psp ?? 'none'}, only the mock psp's page pays here`
    : undefined

/** Why a test is skipped in this shop: `@sign-in` without sign-in, `@no-sign-in` with it; none otherwise. */
export const signInSkip = (tags: string[], signIn: boolean) => {
  if (tags.includes(SIGN_IN_TAG) && !signIn) {
    return 'sign-in: not run in a shop without sign-in (no auth integration)'
  }
  if (tags.includes(NO_SIGN_IN_TAG) && signIn) {
    return 'no-sign-in: runs only in a shop without sign-in (no auth integration)'
  }
  return undefined
}

/** Why a `@webkit` test never runs on WebKit: without `@mobile` the phone-webkit project does not pick it; none otherwise. */
export const webkitTagError = (tags: string[]) =>
  tags.includes(WEBKIT_TAG) && !tags.includes(MOBILE_TAG)
    ? `${WEBKIT_TAG} runs on a phone: tag this test ${MOBILE_TAG} too, or take ${WEBKIT_TAG} off`
    : undefined

/**
 * For a fixture that makes or signs in an account, before it does: fails a test
 * without `@sign-in` (in a shop without sign-in it would fail, not skip), and
 * skips a tagged one in a shop without sign-in. Playwright sets up the context's
 * storage state before `tagGuard`, so the signed-in fixtures cannot leave it to that.
 */
function requireSignIn(testInfo: TestInfo) {
  if (!testInfo.tags.includes(SIGN_IN_TAG)) {
    throw new Error(`uses an account: tag this test ${SIGN_IN_TAG}`)
  }
  const reason = signInSkip(testInfo.tags, SIGNS_IN)
  testInfo.skip(!!reason, reason)
}

const IS_CI = !!process.env.CI
// Either URL alone already sends the run to a deployed shop (config.ts)
export const ALLOWS_ORDERS =
  !(process.env.E2E_STOREFRONT_URL || process.env.E2E_BFF_URL) ||
  process.env.E2E_ALLOW_ORDERS === '1'
const CLEANS_UP = !isMockRun(INTEGRATIONS)

const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  new URL(STOREFRONT_URL).hostname,
  new URL(BFF_URL).hostname,
])

export interface Account {
  email: string
  password: string
  firstName: string
  lastName: string
}

/** The mail mock auth keeps instead of sending it. */
export interface MockInbox {
  passwordResetToken(email: string): Promise<string>
}

type StorageState = Awaited<ReturnType<typeof signIn>>

type TestFixtures = {
  faults: FaultProxy
  mockInbox: MockInbox
  newAccount: Account
  newAccountContext: BrowserContext
  otherDeviceContext: BrowserContext
  signUpAccount: Account
  tagGuard: void
  outsideRequestGuard: void
  runDataCleanup: void
}

type WorkerFixtures = {
  account: Account
}

async function newApiContext(browser: Browser) {
  return browser.newContext({
    baseURL: STOREFRONT_URL,
    storageState: journeyStorageState(STOREFRONT_URL),
    extraHTTPHeaders: SYNTHETIC_TRAFFIC_HEADERS,
  })
}

function accountDetails(label: string): Account {
  return {
    email: uniqueEmail(label),
    password: newPassword(),
    firstName: 'E2E',
    lastName: label,
  }
}

function logAccount(email: string) {
  if (CLEANS_UP) {
    logCreated({
      kind: 'account',
      id: email,
      cleaned: false,
      reason: 'the BFF has no endpoint to delete a customer',
    })
  }
}

/** Registers and confirms an account through the BFF. */
async function createAccount(browser: Browser, label: string) {
  const account = accountDetails(label)
  const context = await newApiContext(browser)
  const api = bffApi(context.request)
  const { emailToken } = await api.post<{ emailToken?: string }>(
    'auth/register',
    { ...account, acceptTerms: true }
  )
  expect(emailToken, 'register returns the confirmation token').toBeTruthy()
  await api.post('auth/confirm-email', { tokenValue: emailToken })
  await context.close()
  logAccount(account.email)
  return account
}

async function signIn(browser: Browser, account: Account) {
  const context = await newApiContext(browser)
  await signInThroughBff(bffApi(context.request), account)
  const state = await context.storageState()
  await context.close()
  return state
}

/** On the local mock stack, aborts browser requests to outside hosts; the returned check fails if any were made. */
async function blockOutsideRequests(context: BrowserContext) {
  if (USES_EXTERNAL_STACK || !isMockRun(INTEGRATIONS)) {
    return () => {}
  }
  const blocked: string[] = []
  await context.route(
    (url) => !LOCAL_HOSTS.has(url.hostname),
    (route) => {
      blocked.push(route.request().url())
      return route.abort('blockedbyclient')
    }
  )
  return () => expect(blocked, 'Browser requests to outside hosts').toEqual([])
}

/** Empties the session's cart and wishlist on integrations that keep them, logging what it could not. */
async function cleanUpSession(context: BrowserContext, testInfo: TestInfo) {
  if (!CLEANS_UP) {
    return
  }
  // The mock forgets everything with its BFF; other backends keep it.
  // Each store keeps its own cart, so a test that switched stores left one in each
  for (const [kind, empty, locale] of [
    ['cart', emptyCart, LOCALE],
    ['cart', emptyCart, OTHER_LOCALE],
    ['wishlist', emptyWishlist, LOCALE],
  ] as const) {
    try {
      const id = await empty(bffApi(context.request, undefined, locale))
      if (id) {
        logCreated({ kind, id, cleaned: true })
      }
    } catch (error) {
      logCreated({
        kind,
        id: testInfo.titlePath.join(' › '),
        cleaned: false,
        reason: String(error),
      })
    }
  }
}

async function emptyCustomerCartFixture(
  { context }: { context: BrowserContext },
  use: () => Promise<void>
) {
  await emptyCart(bffApi(context.request))
  await use()
}

type DeviceOptions = Pick<
  BrowserContextOptions,
  | 'viewport'
  | 'userAgent'
  | 'locale'
  | 'timezoneId'
  | 'isMobile'
  | 'hasTouch'
  | 'deviceScaleFactor'
  | 'extraHTTPHeaders'
>

/** A second browser on the project's device, as the test's own context has it, cleaned up like the test's own. */
async function useDeviceContext(
  browser: Browser,
  device: DeviceOptions,
  storageState: BrowserContextOptions['storageState'],
  use: (context: BrowserContext) => Promise<void>,
  testInfo: TestInfo
) {
  const context = await browser.newContext({
    ...device,
    baseURL: STOREFRONT_URL,
    storageState,
  })
  const attachErrors = collectConsoleErrors(context)
  const expectNoneBlocked = await blockOutsideRequests(context)
  await use(context)
  await attachErrors(testInfo, 'console errors (second browser)')
  await cleanUpSession(context, testInfo)
  await context.close()
  expectNoneBlocked()
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  context: contextWithConsoleErrors,

  tagGuard: [
    async ({}, use, testInfo) => {
      const tagError = webkitTagError(testInfo.tags)
      if (tagError) {
        throw new Error(tagError)
      }
      if (testInfo.tags.includes(MOCK_ONLY_TAG) && !isMockRun(INTEGRATIONS)) {
        testInfo.skip(
          true,
          `mock-only: not run on ${INTEGRATIONS.serves.commerce}, only the mock serves this step`
        )
      }
      const pspSkip = mockPspSkip(testInfo.tags, INTEGRATIONS.serves.psp)
      testInfo.skip(!!pspSkip, pspSkip)
      const signInSkipReason = signInSkip(testInfo.tags, SIGNS_IN)
      testInfo.skip(!!signInSkipReason, signInSkipReason)
      if (testInfo.tags.includes(LOCAL_ONLY_TAG) && IS_CI) {
        testInfo.skip(
          true,
          'local-only: needs an outside test system, not run in CI'
        )
      }
      if (testInfo.tags.includes(PLACES_ORDER_TAG) && !ALLOWS_ORDERS) {
        testInfo.skip(
          true,
          'places-order: a deployed stack takes no test orders unless E2E_ALLOW_ORDERS=1'
        )
      }
      await use()
    },
    { auto: true },
  ],

  outsideRequestGuard: [
    async ({ context }, use) => {
      const expectNoneBlocked = await blockOutsideRequests(context)
      await use()
      expectNoneBlocked()
    },
    { auto: true },
  ],

  runDataCleanup: [
    async ({ context }, use, testInfo) => {
      await use()
      await cleanUpSession(context, testInfo)
    },
    { auto: true },
  ],

  faults: async ({}, use, testInfo) => {
    testInfo.skip(USES_EXTERNAL_STACK, 'needs the local fault proxy')
    await faultProxy.reset()
    await use(faultProxy)
    await faultProxy.reset()
  },

  /** The local stack's mock inbox; a deployed stack keeps it off, so the test is skipped there. */
  mockInbox: async ({ request }, use, testInfo) => {
    requireSignIn(testInfo)
    testInfo.skip(
      USES_EXTERNAL_STACK,
      'needs the mock inbox of the local stack'
    )
    await use({
      passwordResetToken: (email) => readPasswordResetToken(request, email),
    })
  },

  /** An account of its own, not signed in: for a guest who signs in later. */
  newAccount: async ({ browser }, use, testInfo) => {
    requireSignIn(testInfo)
    await use(await createAccount(browser, 'new'))
  },

  signUpAccount: async ({ page }, use, testInfo) => {
    requireSignIn(testInfo)
    const account = accountDetails('signup')
    let registered = false
    page.on('response', (response) => {
      if (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/auth/register') &&
        response.ok()
      ) {
        registered = true
      }
    })
    await use(account)
    if (registered) {
      logAccount(account.email)
    }
  },

  newAccountContext: async (
    {
      browser,
      newAccount,
      viewport,
      userAgent,
      locale,
      timezoneId,
      isMobile,
      hasTouch,
      deviceScaleFactor,
      extraHTTPHeaders,
    },
    use,
    testInfo
  ) => {
    // Fixtures are listed by name: Playwright reads them from the parameter, and refuses a rest element
    await useDeviceContext(
      browser,
      {
        viewport,
        userAgent,
        locale,
        timezoneId,
        isMobile,
        hasTouch,
        deviceScaleFactor,
        extraHTTPHeaders,
      },
      await signIn(browser, newAccount),
      use,
      testInfo
    )
  },

  otherDeviceContext: async (
    {
      browser,
      viewport,
      userAgent,
      locale,
      timezoneId,
      isMobile,
      hasTouch,
      deviceScaleFactor,
      extraHTTPHeaders,
    },
    use,
    testInfo
  ) => {
    await useDeviceContext(
      browser,
      {
        viewport,
        userAgent,
        locale,
        timezoneId,
        isMobile,
        hasTouch,
        deviceScaleFactor,
        extraHTTPHeaders,
      },
      journeyStorageState(STOREFRONT_URL),
      use,
      testInfo
    )
  },

  account: [
    async ({ browser }, use, workerInfo) => {
      const label = `worker${workerInfo.workerIndex}`
      // In a shop without sign-in every test that signs in skips (signedInState): no account to register
      await use(
        SIGNS_IN ? await createAccount(browser, label) : accountDetails(label)
      )
    },
    { scope: 'worker' },
  ],
})

/**
 * Signs in (per test) as the worker's account, with an empty cart. A test that
 * signs out ends only its own session; one that changes the account (its
 * name, addresses, password, e-mail or order history) uses `freshAccountTest`
 * instead.
 */
export const signedInTest = test.extend<{
  signedInState: StorageState
  emptyCustomerCart: void
}>({
  signedInState: async ({ browser, account }, use, testInfo) => {
    requireSignIn(testInfo)
    await use(await signIn(browser, account))
  },
  storageState: async ({ signedInState }, use) => {
    await use(signedInState)
  },
  emptyCustomerCart: [emptyCustomerCartFixture, { auto: true }],
})

/** Signs in as an account of its own: for tests that change the account (name, password, e-mail, addresses, orders) or end its access. */
export const freshAccountTest = test.extend<{
  freshAccount: Account
  signedInState: StorageState
  emptyCustomerCart: void
}>({
  freshAccount: async ({ browser }, use, testInfo) => {
    requireSignIn(testInfo)
    await use(await createAccount(browser, 'fresh'))
  },
  signedInState: async ({ browser, freshAccount }, use) => {
    await use(await signIn(browser, freshAccount))
  },
  storageState: async ({ signedInState }, use) => {
    await use(signedInState)
  },
  emptyCustomerCart: [emptyCustomerCartFixture, { auto: true }],
})

export { expect }
