import assert from 'node:assert/strict'
import { afterEach, describe, it, mock } from 'node:test'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { classifyContentfulError } from '../errors'
import {
  CONTENTFUL_TIMEOUT_MS,
  createGraphQLClient,
} from '../client/graphql-client.module'

const tokens = { space: 'space', environment: 'master', accessToken: 'token' }

describe('the Contentful GraphQL client', () => {
  const original = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = original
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
