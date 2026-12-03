import { integration } from '..'
import { createAlgoliaClient } from '../create-algolia-client'
import { classifyAlgoliaError } from '../errors'

type Answer = { status: number; content: string; isTimedOut: boolean }

/** Every host answers the way the test sets `answer`: the shop's client, on a requester the test controls. */
let answer: Answer
const send = jest.fn(async () => answer)
jest.mock('algoliasearch', () => {
  const actual =
    jest.requireActual<typeof import('algoliasearch')>('algoliasearch')
  return {
    ...actual,
    algoliasearch: (
      ...[appId, apiKey, options]: Parameters<typeof actual.algoliasearch>
    ) =>
      actual.algoliasearch(appId, apiKey, { ...options, requester: { send } }),
  }
})

/** What a search throws when every host answers this way. */
async function searchError(next: Answer): Promise<unknown> {
  answer = next
  send.mockClear()
  const { client } = createAlgoliaClient({
    appId: 'APP',
    searchApiKey: 'key',
    indexName: 'products',
  })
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
    expect(classifyAlgoliaError(await searchError(status(500)))).toBe(
      'unavailable'
    )
  })

  it('reads unreachable hosts as unavailable', async () => {
    expect(
      classifyAlgoliaError(
        await searchError({ status: 0, content: '', isTimedOut: false })
      )
    ).toBe('unavailable')
  })

  it('reads hosts that all timed out as a timeout', async () => {
    expect(
      classifyAlgoliaError(
        await searchError({ status: 0, content: '', isTimedOut: true })
      )
    ).toBe('timeout')
  })

  it('reads a rate limit as unavailable, at once', async () => {
    expect(classifyAlgoliaError(await searchError(status(429)))).toBe(
      'unavailable'
    )
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('reads an answer that is not JSON as a bad gateway', async () => {
    expect(
      classifyAlgoliaError(
        await searchError({
          status: 200,
          content: '<html>Maintenance</html>',
          isTimedOut: false,
        })
      )
    ).toBe('bad-gateway')
  })

  it.each([400, 403, 404])(
    'leaves a %i for a call our own code or config got wrong, so it stays a 500',
    async (code) => {
      expect(
        classifyAlgoliaError(await searchError(status(code)))
      ).toBeUndefined()
    }
  )
})

it('is the classifier the Algolia integration declares', () => {
  expect(integration.classifyError).toBe(classifyAlgoliaError)
})
