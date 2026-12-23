/** Which browser messages reach the report: an event emitter stands in for the browser context. */

import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import type { BrowserContext, TestInfo } from '@playwright/test'
import { collectConsoleErrors } from '../../console-errors'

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

test('a warning, or nothing at all, attaches nothing', async () => {
  assert.deepEqual(await reported(logged('careful', 'warning')), [])
  assert.deepEqual(await reported(), [])
})
