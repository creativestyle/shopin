import { integration } from '..'
import { algoliasearch } from 'algoliasearch'
import { classifyAlgoliaError } from '../errors'

type Answer = { status: number; content: string; isTimedOut: boolean }

/** What a search throws when every host answers the way `answer` does. */
async function searchError(answer: Answer): Promise<unknown> {
  const client = algoliasearch('APP', 'key', {
    requester: { send: async () => answer },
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

  it('reads a rate limit as unavailable', async () => {
    expect(classifyAlgoliaError(await searchError(status(429)))).toBe(
      'unavailable'
    )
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
