import assert from 'node:assert/strict'
import { afterEach, describe, it, mock } from 'node:test'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { classifyContentfulError } from '../errors'
import {
  CONTENTFUL_TIMEOUT_MS,
  createGraphQLClient,
} from '../client/graphql-client.module'

const tokens = { space: 'space', environment: 'master', accessToken: 'token' }

/** Lets pending promise work run; setImmediate is not faked. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** A 429 with this reset (seconds), then an answer. */
function rateLimitedOnce(reset: string) {
  const platformFetch = mock.fn<typeof globalThis.fetch>()
  platformFetch.mock.mockImplementationOnce(
    () =>
      Promise.resolve(
        new Response(null, {
          status: 429,
          headers: { 'X-Contentful-RateLimit-Reset': reset },
        })
      ),
    0
  )
  platformFetch.mock.mockImplementationOnce(
    () =>
      Promise.resolve(
        Response.json({ data: { pageCollection: { total: 3 } } })
      ),
    1
  )
  globalThis.fetch = platformFetch
  return platformFetch
}

describe('the Contentful GraphQL client', () => {
  const original = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = original
    mock.timers.reset()
    mock.restoreAll()
  })

  it('calls the platform fetch, so an unreachable host reads as unavailable', async () => {
    globalThis.fetch = mock.fn<typeof globalThis.fetch>(() =>
      Promise.reject(new TypeError('fetch failed'))
    )

    const error = await createGraphQLClient(tokens)
      .request('{ pageCollection { total } }')
      .catch((e: unknown) => e)

    assert.equal(classifyContentfulError(error), 'unavailable')
  })

  it('retries a 503 and answers with the attempt that follows', async () => {
    const platformFetch = mock.fn<typeof globalThis.fetch>()
    platformFetch.mock.mockImplementationOnce(
      () => Promise.resolve(new Response(null, { status: 503 })),
      0
    )
    platformFetch.mock.mockImplementationOnce(
      () =>
        Promise.resolve(
          Response.json({ data: { pageCollection: { total: 3 } } })
        ),
      1
    )
    globalThis.fetch = platformFetch

    const data = await createGraphQLClient(tokens).request<{
      pageCollection: { total: number }
    }>('{ pageCollection { total } }')

    assert.equal(data.pageCollection.total, 3)
    assert.equal(platformFetch.mock.callCount(), 2)
  })

  it('retries a 429 after its X-Contentful-RateLimit-Reset and answers', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const platformFetch = rateLimitedOnce('1')
    const call = createGraphQLClient(tokens).request<{
      pageCollection: { total: number }
    }>('{ pageCollection { total } }')
    await settle()
    mock.timers.tick(999)
    await settle()
    assert.equal(platformFetch.mock.callCount(), 1)
    mock.timers.tick(1)

    assert.equal((await call).pageCollection.total, 3)
    assert.equal(platformFetch.mock.callCount(), 2)
  })

  it('answers a 429 whose X-Contentful-RateLimit-Reset is over 2 s as rate-limited at once', async () => {
    const platformFetch = rateLimitedOnce('3')

    const error = await createGraphQLClient(tokens)
      .request('{ pageCollection { total } }')
      .catch((e: unknown) => e)

    assert.equal(classifyContentfulError(error), 'rate-limited')
    assert.equal(platformFetch.mock.callCount(), 1)
  })

  it('gives every call a timeout', async () => {
    const platformFetch = mock.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(Response.json({ data: { pageCollection: { total: 0 } } }))
    )
    globalThis.fetch = platformFetch
    const timeout = mock.method(AbortSignal, 'timeout')

    await createGraphQLClient(tokens).request('{ pageCollection { total } }')

    assert.ok(calledWith(timeout, CONTENTFUL_TIMEOUT_MS))
    assert.equal(
      platformFetch.mock.calls[0]?.arguments[1]?.signal,
      timeout.mock.calls[0]?.result
    )
  })
})
