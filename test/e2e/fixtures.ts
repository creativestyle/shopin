/**
 * Playwright's `test` for the platform specs. Errors the browser logs are
 * attached to the test's report (console-errors.ts).
 */

import { test as base, expect } from '@playwright/test'
import { contextWithConsoleErrors } from './console-errors'

export const test = base.extend({ context: contextWithConsoleErrors })

export { expect }
