/** Errors the browser logs reach the test's report, in both suites and in a second browser. */

import {
  LOG_ERRORS,
  storageStateExpectingLoggedErrors as storageState,
} from '../console-errors'
import { test as platform } from '../fixtures'
import { test as journey } from '../journeys/support/fixtures'

const TAGS = ['@desktop', '@priority-low', '@unverified']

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
