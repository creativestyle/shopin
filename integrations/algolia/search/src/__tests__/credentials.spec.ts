import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { createAlgoliaClient } from '../create-algolia-client'
import {
  ALGOLIA_CHECK_TIMEOUT_MS,
  AlgoliaCredentialsCheck,
} from '../algolia-service-provider'

type Answer = { status: number; content: string; isTimedOut: boolean }

/** The shop's client, its requester answering every host with `send`. */
const check = (send: () => Promise<Answer>) => {
  const { client } = createAlgoliaClient({
    appId: 'APP',
    searchApiKey: 'key',
    indexName: 'products',
  })
  // The transporter calls send() on the requester it holds, read at each request
  mock.method(client.transporter.requester, 'send', send)
  return new AlgoliaCredentialsCheck(client, 'products').check()
}
const answering = (answer: Answer) => async () => answer
const status = (code: number, body: unknown): Answer => ({
  status: code,
  content: JSON.stringify(body),
  isTimedOut: false,
})

/** Lets the pending promise work run: setImmediate stays on Node's own timers. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

describe("Algolia's check at start", () => {
  afterEach(() => {
    mock.timers.reset()
    mock.restoreAll()
  })

  it('fails when Algolia rejects the search key (403)', async () => {
    assert.equal(
      await check(
        answering(
          status(403, {
            message: 'Invalid Application-ID or API key',
            status: 403,
          })
        )
      ),
      false
    )
  })

  it('passes when Algolia answers', async () => {
    assert.equal(
      await check(answering(status(200, { hits: [], nbHits: 0 }))),
      true
    )
  })

  it('passes with a warning when no host answers', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    assert.equal(
      await check(answering({ status: 0, content: '', isTimedOut: false })),
      true
    )
    assert.equal(warn.mock.callCount(), 1)
  })

  it('logs a failed check with its error, keeping the error text out of the message', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const failure = new Error('Jane Doe, +49 170 1234567: request failed')
    assert.equal(await check(() => Promise.reject(failure)), true)
    assert.deepEqual(warn.mock.calls[0].arguments, [
      { err: failure },
      'Could not check the Algolia credentials at start',
    ])
  })

  it('passes with a warning when Algolia does not answer within the time limit, so the start goes on', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const result = check(() => new Promise<Answer>(() => {}))
    await settle()
    mock.timers.tick(ALGOLIA_CHECK_TIMEOUT_MS)
    assert.equal(await result, true)
    assert.ok(
      calledWith(
        warn,
        (message: unknown) =>
          typeof message === 'string' && message.includes('no answer')
      )
    )
  })
})
