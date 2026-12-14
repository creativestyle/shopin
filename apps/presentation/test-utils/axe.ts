import axe from 'axe-core'

/**
 * Every axe rule the component check turns off, with the reason. jsdom has no layout and computes no colours, so
 * the rules that need a real browser run in the page-level check instead, on
 * the pages and overlays it opens: not on the account overview or a form showing its errors. That check runs the WCAG 2.2 A and AA rules only: axe's best-practice rules (landmarks, headings, dialog names)
 * run here, on the components, and on no whole page.
 */
export const AXE_RULES_OFF: Record<string, string> = {
  'color-contrast': 'needs computed colours; covered by the page-level check',
  'target-size': 'needs layout; covered by the page-level check',
}

// axe measures icon ligatures on a canvas, which jsdom lacks; without one it treats the text as text.
HTMLCanvasElement.prototype.getContext = () => null

/** Runs the axe rule check on `container` and fails with each violation's rule, help text and elements' markup. */
export async function expectNoAxeViolations(container: Element) {
  const { violations } = await axe.run(container, {
    rules: Object.fromEntries(
      Object.keys(AXE_RULES_OFF).map((id) => [id, { enabled: false }])
    ),
  })
  const report = violations.map(
    ({ id, help, nodes }) =>
      `${id}: ${help}\n${nodes.map(({ html }) => `  ${html}`).join('\n')}`
  )
  expect(report).toEqual([])
}
