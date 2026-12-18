import { act } from '@testing-library/react'
import axe from 'axe-core'

/**
 * Every axe rule the component check turns off, with the reason. jsdom has no layout and computes no colours, so
 * the rules that need a real browser run in the page-level check instead, on
 * the pages and overlays it opens: not on the account overview or a form showing its errors. That check runs the WCAG 2.2 A and AA rules only: axe's best-practice rules (landmarks, headings, dialog names)
 * run here, on the components, and on no whole page.
 */
const AXE_RULES_OFF: Record<string, string> = {
  'color-contrast': 'needs computed colours; covered by the page-level check',
  'target-size': 'needs layout; covered by the page-level check',
  'label-content-name-mismatch':
    'its icon-ligature check needs a canvas, which jsdom lacks, so it throws; and the next-intl mock renders keys, so names would not match the text; covered by the page-level check (wcag21a)',
}

/** Runs the axe rule check on `container` and fails with each violation's rule, help text and elements' markup, and with each rule that could not run. */
export async function expectNoAxeViolations(container: Element) {
  // next/link schedules a state update on idle; act flushes it inside the test.
  const { violations, incomplete } = await act(() =>
    axe.run(container, {
      rules: Object.fromEntries(
        Object.keys(AXE_RULES_OFF).map((id) => [id, { enabled: false }])
      ),
    })
  )
  const report = [
    ...violations.map(
      ({ id, help, nodes }) =>
        `${id}: ${help}\n${nodes.map(({ html }) => `  ${html}`).join('\n')}`
    ),
    ...incomplete
      .filter((result) => 'error' in result)
      .map(
        ({ id, error }) =>
          `${id}: the rule threw and did not run: ${error?.message}`
      ),
  ]
  expect(report).toEqual([])
}
