import type { BrowserContext, TestInfo } from '@playwright/test'

/** next-intl's report of a missing translation: the error's class name (minified in a production build), then its code. */
const MISSING_TRANSLATION = /^[\w$]+: MISSING_MESSAGE\b/

/**
 * Collects the context's `console.error` messages, except missing translations, and its uncaught errors; the
 * returned function attaches them to the test's report. It fails no test: some cause errors on purpose.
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
  context.on('weberror', (error) =>
    add(`Uncaught ${error.error()}`, error.page()?.url(), error.location().url)
  )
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
