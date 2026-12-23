/** Errors the browser logs reach the test's report, in both suites and in a second browser. */

import type { PlaywrightTestOptions, TestInfo } from '@playwright/test'
import { expect, test as platform } from '../fixtures'
import { test as journey } from '../journeys/support/fixtures'

const TAGS = ['@desktop', '@priority-low', '@unverified']

/** Run on a blank page, where the shop logs nothing; done once the uncaught error is thrown. */
const LOG_ERRORS = `new Promise((done) => {
  console.error('planted')
  console.error('a: MISSING_MESSAGE: a.nope (en-US)')
  setTimeout(() => { setTimeout(done); throw new Error('planted too') })
})`

/**
 * Checks the report after the test. `context` attaches when it ends, and it depends on `storageState`, which
 * therefore ends later. Here and not in shared code, because no other test needs it.
 */
const storageState = async (
  { storageState }: Pick<PlaywrightTestOptions, 'storageState'>,
  use: (state: PlaywrightTestOptions['storageState']) => Promise<void>,
  { attachments }: TestInfo
) => {
  await use(storageState)
  const errors = attachments.filter(({ name }) => /^console errors/.test(name))
  expect(errors.map(({ body }) => String(body))).toEqual([
    expect.stringMatching(/^planted\n[^]*\n\nUncaught Error: planted too\n/),
  ])
}

platform.describe('In the test report', { tag: TAGS }, () => {
  const test = platform.extend({ storageState })
  test('platform console errors', ({ page }) => page.evaluate(LOG_ERRORS))
})

journey.describe('In the test report', { tag: TAGS }, () => {
  const test = journey.extend({ storageState })
  test('journey console errors', ({ page }) => page.evaluate(LOG_ERRORS))
  test("second browser's console errors", async ({ otherDeviceContext }) =>
    (await otherDeviceContext.newPage()).evaluate(LOG_ERRORS))
})
