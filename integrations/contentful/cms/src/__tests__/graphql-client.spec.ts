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
    jest.restoreAllMocks()
  })

  it('calls the platform fetch, so an unreachable host reads as unavailable', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.reject(new TypeError('fetch failed'))
    )

    const error = await createGraphQLClient(tokens)
      .request('{ pageCollection { total } }')
      .catch((e: unknown) => e)

    expect(classifyContentfulError(error)).toBe('unavailable')
  })

  it('gives every call a timeout', async () => {
    const platformFetch = jest.fn<
      Promise<Response>,
      Parameters<typeof globalThis.fetch>
    >(() =>
      Promise.resolve(Response.json({ data: { pageCollection: { total: 0 } } }))
    )
    globalThis.fetch = platformFetch
    const timeout = jest.spyOn(AbortSignal, 'timeout')

    await createGraphQLClient(tokens).request('{ pageCollection { total } }')

    expect(timeout).toHaveBeenCalledWith(CONTENTFUL_TIMEOUT_MS)
    expect(platformFetch.mock.calls[0][1]?.signal).toBe(
      timeout.mock.results[0].value
    )
  })
})
