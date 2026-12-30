import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { classifyAlgoliaError } from '../errors'
import {
  ALGOLIA_HOST_TIMEOUT_MS,
  createAlgoliaClient,
  rateLimitRequester,
} from '../create-algolia-client'

type Requester = Parameters<typeof rateLimitRequester>[0]
type Answer = Awaited<ReturnType<Requester['send']>>

const request = {
  url: 'https://app.algolia.net/1/indexes/products/query',
  method: 'POST',
  headers: {},
  connectTimeout: 2000,
  responseTimeout: 2000,
} as Parameters<Requester['send']>[0]

const answer = (status: number, headers?: Record<string, string>): Answer => ({
  status,
  content: '{}',
  isTimedOut: false,
  headers,
})

/** A requester answering each send with the next answer. */
function hosts(...answers: Answer[]) {
  const send = mock.fn(async () => answers.shift() ?? answer(200))
  return { send, requester: rateLimitRequester({ send } as Requester) }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

describe('rateLimitRequester', () => {
  afterEach(() => mock.timers.reset())

  it('sends once more after the wait a 429 gives in Retry-After', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const { send, requester } = hosts(answer(429, { 'retry-after': '1' }))
    const call = requester.send(request)
    await settle()
    mock.timers.tick(999)
    await settle()
    assert.equal(send.mock.callCount(), 1)
    mock.timers.tick(1)
    assert.equal((await call).status, 200)
    assert.equal(send.mock.callCount(), 2)
  })

  it('returns the second 429 when the one more send is limited too: two sends', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const second = answer(429, { 'retry-after': '1' })
    const { send, requester } = hosts(
      answer(429, { 'retry-after': '1' }),
      second
    )
    const call = requester.send(request)
    await settle()
    mock.timers.tick(1000)
    await settle()
    mock.timers.tick(1000)
    await settle()
    assert.equal(send.mock.callCount(), 2)
    assert.equal(await call, second)
  })

  for (const [name, headers] of [
    ['without Retry-After', undefined],
    ['whose Retry-After is over 2 s', { 'retry-after': '3' }],
  ] as const) {
    it(`returns a 429 ${name} at once`, async () => {
      const { send, requester } = hosts(answer(429, headers))
      assert.equal((await requester.send(request)).status, 429)
      assert.equal(send.mock.callCount(), 1)
    })
  }

  it('leaves a 503 to the client: one send', async () => {
    const { send, requester } = hosts(answer(503, { 'retry-after': '1' }))
    assert.equal((await requester.send(request)).status, 503)
    assert.equal(send.mock.callCount(), 1)
  })

  it('is the requester the shop client sends through', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const { send } = hosts(answer(429, { 'retry-after': '1' }))
    const { client } = createAlgoliaClient(
      { appId: 'APP', searchApiKey: 'key', indexName: 'products' },
      { send } as Requester
    )
    const search = client.searchSingleIndex({
      indexName: 'products',
      searchParams: { query: 'x' },
    })
    await settle()
    mock.timers.tick(1000)

    await search
    assert.equal(send.mock.callCount(), 2)
  })
})

describe('hosts that never answer', () => {
  afterEach(() => mock.timers.reset())

  /** A host that lets each send run into the timeout it was given, as Node's requester does. */
  const silent = (part: 'connectTimeout' | 'responseTimeout') =>
    mock.fn(
      (sent: typeof request) =>
        new Promise<Answer>((resolve) =>
          setTimeout(
            () => resolve({ ...answer(0), isTimedOut: true }),
            sent[part]
          )
        )
    )

  for (const part of ['connectTimeout', 'responseTimeout'] as const) {
    it(`end a search after the ${part} of four hosts, each time`, async () => {
      mock.timers.enable({ apis: ['setTimeout'] })
      const send = silent(part)
      const { client } = createAlgoliaClient(
        { appId: 'APP', searchApiKey: 'key', indexName: 'products' },
        { send } as Requester
      )
      // The second search starts with all four hosts marked as timed out
      for (const sends of [4, 8]) {
        let error: unknown
        void client
          .searchSingleIndex({ indexName: 'products' })
          .catch((e: unknown) => (error = e))
        for (let host = 1; host <= 4; host++) {
          await settle()
          assert.equal(error, undefined)
          mock.timers.tick(ALGOLIA_HOST_TIMEOUT_MS)
        }
        await settle()
        assert.equal(classifyAlgoliaError(error), 'timeout')
        assert.equal(send.mock.callCount(), sends)
      }
    })
  }
})
