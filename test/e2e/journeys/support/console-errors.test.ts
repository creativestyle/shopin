/** Which browser messages reach the report and the CI summary: an event emitter stands in for the browser context. */

import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'
import type { BrowserContext, TestInfo } from '@playwright/test'
import type { FullResult, TestCase } from '@playwright/test/reporter'
import { collectConsoleErrors } from '../../console-errors'
import CiSummaryReporter from '../../reporters/ci-summary'

const FROM = {
  page: () => ({ url: () => '/cart' }),
  location: () => ({ url: '/app.js' }),
}
const logged = (text: string, type = 'error') =>
  ['console', { ...FROM, type: () => type, text: () => text }] as const
const uncaught = (error: Error) =>
  ['weberror', { ...FROM, error: () => error }] as const

/** What the report holds after the browser sent these events. */
async function reported(
  ...events: ReturnType<typeof logged | typeof uncaught>[]
) {
  const context = new EventEmitter()
  const attached: string[] = []
  const attach = async (name: string, { body }: { body: string }) =>
    attached.push(name, body)
  const done = collectConsoleErrors(context as unknown as BrowserContext)
  events.forEach(([name, event]) => context.emit(name, event))
  await done({ attach } as unknown as TestInfo)
  return attached
}

test('console.error and uncaught errors are attached, with addresses', async () => {
  const from = '\n  page: /cart\n  source: /app.js'
  assert.deepEqual(
    await reported(logged('broken'), uncaught(new Error('React #418'))),
    ['console errors', `broken${from}\n\nUncaught Error: React #418${from}`]
  )
})

test('missing translations are left out, in both builds of next-intl', async () => {
  const development = 'IntlError: MISSING_MESSAGE: Could not resolve `a.nope`'
  const production = 'a: MISSING_MESSAGE: a.nope (en-US)'
  assert.deepEqual(await reported(logged(development)), [])
  assert.deepEqual(await reported(logged(production)), [])
})

test('an error that only mentions the code is attached', async () => {
  const text = 'Error: Request failed: MISSING_MESSAGE'
  assert.equal((await reported(logged(text))).length, 2)
})

/** WebKit's report of a refused fetch as Playwright gives it, the address cut at its first colon. */
const refusedFetch = (address: string, reason = 'access control checks') => {
  const [scheme, rest] = address.split(/:\/(?=\/)/)
  const error = new Error(`${rest} due to ${reason}.`)
  error.name = `Fetch API cannot load ${scheme}`
  return uncaught(error)
}

test("WebKit's refused prefetches of a page being left are left out", async () => {
  for (const address of [
    'http://localhost:3200/cart?_rsc=y4FODXdgq6pXzZXl',
    'http://localhost:3200/p/a-b?variantId=1&_rsc=a1',
    'https://shop.test/?_rsc=a1&x=1',
  ]) {
    assert.deepEqual(await reported(refusedFetch(address)), [], address)
  }
})

test('any other refused fetch, or another error on a prefetch, is attached', async () => {
  for (const event of [
    refusedFetch('http://localhost:4100/bff/cart'),
    refusedFetch('http://localhost:4100/bff/search?query=_rsc'),
    refusedFetch('http://localhost:3200/_rsc=1'),
    refusedFetch('http://localhost:3200/cart?x_rsc=1'),
    refusedFetch('http://localhost:3200/cart?_rsc=a1', 'a redirect'),
    uncaught(new Error('/localhost:3200/cart?_rsc=a1 is broken')),
  ]) {
    assert.equal((await reported(event)).length, 2, String(event[1]))
  }
})

test('a warning, or nothing at all, attaches nothing', async () => {
  assert.deepEqual(await reported(logged('careful', 'warning')), [])
  assert.deepEqual(await reported(), [])
})

/** The lines of the CI summary's section on console errors, if any, for tests given as what each attempt attached. */
function summarised(tests: Record<string, string[][]>) {
  const reporter = new CiSummaryReporter()
  for (const [name, attempts] of Object.entries(tests)) {
    const results = attempts.map(([attachment, body]) => ({
      attachments: body ? [{ name: attachment, body: Buffer.from(body) }] : [],
    }))
    const testCase = {
      results,
      outcome: () => 'expected',
      titlePath: () => ['', name],
    } as unknown as TestCase
    results.forEach((result) => reporter.onTestEnd(testCase, result as never))
  }
  delete process.env.GITHUB_STEP_SUMMARY // printed instead, in CI too
  const log = mock.method(console, 'log', () => {})
  reporter.onEnd({ status: 'passed' } as FullResult)
  log.mock.restore()
  const [, section] = String(log.mock.calls[0].arguments[0]).split(
    '### Console errors (no test fails for them)\n\n'
  )
  return section?.split('\n').filter(Boolean)
}

test('the summary groups errors by first line and counts each test once', async () => {
  const broken = await reported(logged('broken\n\n  at a'), logged('broken'))
  const [, second] = await reported(logged('rare'), logged('broken'))
  assert.deepEqual(
    summarised({
      'second browser': [['console errors (second browser)', second]],
      'retried, then clean': [broken, broken, []],
      'other attachment': [['trace', second]],
    }),
    [
      '- `broken` — tests: 2, such as second browser',
      '- `rare` — tests: 1, such as second browser',
    ]
  )
})

test('the summary prints no query, fragment or address line, and no Markdown', async () => {
  const errors = await reported(
    logged('GET https://a.test/b?token=1 and /c#token=2 failed #418'),
    logged('cart?token=1 failed #418 a?.b x?'),
    logged('`[x](https://a.test)`\r# title'),
    logged('')
  )
  assert.deepEqual(summarised({ one: [errors] }), [
    '- `GET https://a.test/b and /c failed #418` — tests: 1, such as one',
    '- `cart failed #418 a?.b x?` — tests: 1, such as one',
    "- `'[x](https://a.test)'` — tests: 1, such as one",
    '- `(no text)` — tests: 1, such as one',
  ])
})

test('the summary limits the length of a line and the number of errors', async () => {
  const errors = Array.from({ length: 23 }, (_, i) =>
    logged(`${i} `.padEnd(300, 'x'))
  )
  const lines = summarised({ one: [await reported(...errors)] }) ?? []
  assert.equal(lines.length, 21)
  assert.equal(
    lines[0],
    `- \`${'0 '.padEnd(200, 'x')}…\` — tests: 1, such as one`
  )
  assert.equal(lines[20], '- Left out: 3 more')
})

test('the summary has no section without errors', () => {
  assert.equal(summarised({ one: [[]] }), undefined)
})
