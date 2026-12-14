import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { integration } from '..'
import { createAlgoliaClient } from '../create-algolia-client'
import { classifyAlgoliaError } from '../errors'

type Answer = { status: number; content: string; isTimedOut: boolean }

/** Every host answers the way the test sets `answer`: the shop's client, on a requester the test controls. */
let answer: Answer
const send = mock.fn(async () => answer)

/** What a search throws when every host answers this way. */
async function searchError(next: Answer): Promise<unknown> {
  answer = next
  send.mock.resetCalls()
  const { client } = createAlgoliaClient({
    appId: 'APP',
    searchApiKey: 'key',
    indexName: 'products',
  })
  // The transporter calls send() on the requester it holds, read at each request
  mock.method(client.transporter.requester, 'send', send)
  return client
    .searchSingleIndex({ indexName: 'products', searchParams: { query: 'x' } })
    .then(() => {
      throw new Error('expected the search to fail')
    })
    .catch((error: unknown) => error)
}

const status = (code: number, message = 'm'): Answer => ({
  status: code,
  content: JSON.stringify({ message, status: code }),
  isTimedOut: false,
})

describe('classifyAlgoliaError', () => {
  it('reads hosts answering 5xx as unavailable', async () => {
    assert.equal(
      classifyAlgoliaError(await searchError(status(500))),
      'unavailable'
    )
  })

  it('reads unreachable hosts as unavailable', async () => {
    assert.equal(
      classifyAlgoliaError(
        await searchError({ status: 0, content: '', isTimedOut: false })
      ),
      'unavailable'
    )
  })

  it('reads hosts that all timed out as a timeout', async () => {
    assert.equal(
      classifyAlgoliaError(
        await searchError({ status: 0, content: '', isTimedOut: true })
      ),
      'timeout'
    )
  })

  it('reads a rate limit as rate-limited, at once', async () => {
    assert.equal(
      classifyAlgoliaError(await searchError(status(429))),
      'rate-limited'
    )
    assert.equal(send.mock.callCount(), 1)
  })

  it('reads an answer that is not JSON as a bad gateway', async () => {
    assert.equal(
      classifyAlgoliaError(
        await searchError({
          status: 200,
          content: '<html>Maintenance</html>',
          isTimedOut: false,
        })
      ),
      'bad-gateway'
    )
  })

  for (const code of [400, 403, 404]) {
    it(`leaves a ${code} for a call our own code or config got wrong, so it stays a 500`, async () => {
      assert.equal(
        classifyAlgoliaError(await searchError(status(code))),
        undefined
      )
    })
  }
})

it('is the classifier the Algolia integration declares', () => {
  assert.equal(integration.classifyError, classifyAlgoliaError)
})
