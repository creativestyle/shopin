/**
 * The page-level accessibility check: axe's WCAG 2.2 A and AA rules on the
 * page as a shopper sees it, menus and dialogs open included.
 */

import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/** axe's tags for the WCAG 2.0, 2.1 and 2.2 A and AA rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Rules the check leaves out, by axe rule id, each with its reason. The one place for them. */
export const EXCLUDED_RULES: Record<string, string> = {}

/** Elements the check leaves out, by CSS selector, each with its reason. The one place for them. */
export const EXCLUDED_ELEMENTS: Record<string, string> = {}

/** Waits until every finite animation and transition has finished: contrast read mid-fade is wrong. */
async function waitForAnimations(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().iterations !== Infinity
        )
        .map((animation) => animation.finished.catch(() => undefined))
    )
  )
}

/** Checks the page as it is now breaks no WCAG 2.2 A or AA rule; lists each violation with its elements. */
export async function expectNoAccessibilityViolations(page: Page) {
  await waitForAnimations(page)
  let builder = new AxeBuilder({ page })
    .withTags(WCAG_22_AA)
    .disableRules(Object.keys(EXCLUDED_RULES))
  for (const selector of Object.keys(EXCLUDED_ELEMENTS)) {
    builder = builder.exclude(selector)
  }
  const { violations } = await builder.analyze()

  expect(
    violations.map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      help: violation.help,
      elements: violation.nodes.map((node) => node.target.join(' ')),
    })),
    'WCAG 2.2 A and AA violations'
  ).toEqual([])
}
