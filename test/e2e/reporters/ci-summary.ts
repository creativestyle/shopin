/**
 * Writes a run summary to the GitHub job summary ($GITHUB_STEP_SUMMARY):
 * the run's language, counts per outcome, and every flaky, failed or not-run
 * test by name, so a test that passed only on retry is visible instead of
 * looking green. Then the errors the browser logged (console-errors.ts), which
 * fail no test.
 */

import { appendFileSync } from 'node:fs'
import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter'
import { LOCALE } from '../journeys/support/i18n'

type Outcome = ReturnType<TestCase['outcome']>

const HEADINGS: Record<Outcome, string> = {
  flaky: 'Flaky (passed only on retry)',
  unexpected: 'Failed',
  skipped: 'Not run',
  expected: 'Passed',
}

const MAX_ERRORS = 20
const MAX_ERROR_LENGTH = 200

/** One entry of a `console errors` attachment: the error's text, then the addresses it came from. */
const LOGGED_ERROR = /([^]*?)\n {2}page: .*\n {2}source: .*(?:\n\n|$)/g

const title = (test: TestCase) => test.titlePath().filter(Boolean).join(' › ')

/**
 * An error's first line as Markdown code. The summary is public and the text comes from a page: addresses lose
 * their query and fragment, which can carry tokens, and no backtick can end the code. Without a slash, only one
 * with a `=` counts as a query or fragment: `#418` and `a?.b` stay.
 */
function errorLine(text: string) {
  const line = text
    .trim()
    .split(/[\r\n]/)[0]
    .replace(/(\/[^\s?#]*)[?#]\S*|[?#][^\s=]*=\S*/g, '$1')
    .replaceAll('`', "'")
  const cut = line.length > MAX_ERROR_LENGTH
  return `\`${line.slice(0, MAX_ERROR_LENGTH) || '(no text)'}${cut ? '…' : ''}\``
}

/** The section on console errors: each error once, with how many tests logged it in any attempt; most tests first. */
function consoleErrorSection(tests: Iterable<TestCase>) {
  const testsByError = new Map<string, TestCase[]>()
  for (const test of tests) {
    const logged = test.results
      .flatMap(({ attachments }) => attachments)
      .filter(({ name }) => name.startsWith('console errors'))
      .flatMap(({ body }) => [...String(body).matchAll(LOGGED_ERROR)])
    for (const error of new Set(logged.map(([, text]) => errorLine(text)))) {
      testsByError.set(error, [...(testsByError.get(error) ?? []), test])
    }
  }
  const lines = [...testsByError]
    .sort(([, a], [, b]) => b.length - a.length)
    .map(
      ([error, on]) =>
        `- ${error} — tests: ${on.length}, such as ${title(on[0])}`
    )
  if (lines.length > MAX_ERRORS) {
    lines.push(`- Left out: ${lines.splice(MAX_ERRORS).length} more`)
  }
  return lines.length
    ? ['', '### Console errors (no test fails for them)', '', ...lines]
    : []
}

export default class CiSummaryReporter implements Reporter {
  private readonly tests = new Map<TestCase, TestResult>()

  onTestEnd(test: TestCase, result: TestResult) {
    this.tests.set(test, result)
  }

  onEnd(result: FullResult) {
    const byOutcome = new Map<Outcome, TestCase[]>()
    for (const test of this.tests.keys()) {
      const outcome = test.outcome()
      byOutcome.set(outcome, [...(byOutcome.get(outcome) ?? []), test])
    }

    const skipReason = (test: TestCase) =>
      test.annotations.find((a) => a.type === 'skip')?.description

    const lines = [
      `## E2E in ${LOCALE}${process.env.E2E_FAULT_RUN === '1' ? ' (fault specs)' : ''}: ${result.status}`,
      '',
      ...(['expected', 'flaky', 'unexpected', 'skipped'] as Outcome[]).map(
        (outcome) =>
          `- ${HEADINGS[outcome]}: ${byOutcome.get(outcome)?.length ?? 0}`
      ),
    ]
    for (const outcome of ['flaky', 'unexpected', 'skipped'] as Outcome[]) {
      const tests = byOutcome.get(outcome)
      if (!tests?.length) {
        continue
      }
      lines.push('', `### ${HEADINGS[outcome]}`, '')
      for (const test of tests) {
        const reason = outcome === 'skipped' ? skipReason(test) : undefined
        lines.push(`- ${title(test)}${reason ? ` — ${reason}` : ''}`)
      }
    }

    lines.push(...consoleErrorSection(this.tests.keys()))

    const summary = `${lines.join('\n')}\n`
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
    } else {
      console.log(summary)
    }
  }

  printsToStdio() {
    return !process.env.GITHUB_STEP_SUMMARY
  }
}
