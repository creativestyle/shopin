import {
  expect,
  type BrowserContext,
  type PlaywrightTestOptions,
  type TestInfo,
} from '@playwright/test'

/** next-intl's report of a missing translation: the error's class name (minified in a production build), then its code. */
const MISSING_TRANSLATION = /^[\w$]+: MISSING_MESSAGE\b/

/**
 * WebKit's report of a fetch the page starts while it is being left, as Next's queue does with its prefetches (`_rsc`).
 * Playwright takes the address's first colon for the end of the error's name, hence the space for a slash.
 */
const PREFETCH_ON_LEAVING =
  /^Fetch API cannot load https?: \/\S*[?&]_rsc=\S* due to access control checks\.$/

/**
 * Collects the context's `console.error` messages, except missing translations, and its uncaught errors, except
 * WebKit's on prefetches of a page being left; the returned function attaches them to the test's report. It fails no
 * test: some cause errors on purpose.
 *
 * They are attached as logged, addresses with their tokens included: test values on the local stack, but a run
 * against a deployed shop puts that shop's in its report.
 */
export function collectConsoleErrors(context: BrowserContext) {
  const errors: string[] = []
  const add = (text: string, page?: string, source?: string) =>
    errors.push(`${text}\n  page: ${page}\n  source: ${source}`)
  context.on('console', (message) => {
    if (
      message.type() === 'error' &&
      !MISSING_TRANSLATION.test(message.text())
    ) {
      add(message.text(), message.page()?.url(), message.location().url)
    }
  })
  // React's hydration errors arrive here, not as console messages
  context.on('weberror', (error) => {
    const text = String(error.error())
    if (!PREFETCH_ON_LEAVING.test(text)) {
      add(`Uncaught ${text}`, error.page()?.url(), error.location().url)
    }
  })
  return async (testInfo: TestInfo, name = 'console errors') => {
    if (errors.length) {
      await testInfo.attach(name, { body: errors.join('\n\n') })
    }
  }
}

/** The `context` fixture of both suites: the test's own browser, its console errors attached at the end. */
export async function contextWithConsoleErrors(
  { context }: { context: BrowserContext },
  use: (context: BrowserContext) => Promise<void>,
  testInfo: TestInfo
) {
  const attachErrors = collectConsoleErrors(context)
  await use(context)
  await attachErrors(testInfo)
}

/**
 * A browser script that logs an error, a missing translation as next-intl reports it, and an uncaught error. Run it
 * on a blank page, where the shop logs nothing; it is done once the uncaught error is thrown.
 */
export const LOG_ERRORS = `new Promise((done) => {
  console.error('planted')
  console.error(new (class IntlError extends Error {})('MISSING_MESSAGE: a.nope (en-US)'))
  setTimeout(() => { setTimeout(done); throw new Error('planted too') })
})`

/**
 * A `storageState` fixture that checks, after the test, that its report holds the errors of `LOG_ERRORS` and not the
 * missing translation. `context` attaches them when it ends, and it depends on `storageState`, which ends later.
 */
export async function storageStateExpectingLoggedErrors(
  { storageState }: Pick<PlaywrightTestOptions, 'storageState'>,
  use: (state: PlaywrightTestOptions['storageState']) => Promise<void>,
  { attachments }: TestInfo
) {
  await use(storageState)
  const errors = attachments.filter(({ name }) => /^console errors/.test(name))
  expect(errors.map(({ body }) => String(body))).toEqual([
    expect.stringMatching(
      /^planted\n {2}page: [^\n]*\n {2}source: [^\n]*\n\nUncaught Error: planted too\n/
    ),
  ])
}
