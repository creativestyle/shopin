import { Logger } from '@nestjs/common'
import { createAlgoliaClient } from '../create-algolia-client'
import {
  ALGOLIA_CHECK_TIMEOUT_MS,
  AlgoliaCredentialsCheck,
} from '../algolia-service-provider'

type Answer = { status: number; content: string; isTimedOut: boolean }

/** Every host answers the way the test sets `answer`: the shop's client, on a requester the test controls. */
let answer: Answer
const send = jest.fn(async (): Promise<Answer> => answer)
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

const check = (next: Answer) => {
  answer = next
  const { client } = createAlgoliaClient({
    appId: 'APP',
    searchApiKey: 'key',
    indexName: 'products',
  })
  return new AlgoliaCredentialsCheck(client, 'products').check()
}
const status = (code: number, body: unknown): Answer => ({
  status: code,
  content: JSON.stringify(body),
  isTimedOut: false,
})

describe("Algolia's check at start", () => {
  afterEach(() => jest.restoreAllMocks())

  it('fails when Algolia rejects the application id or key', async () => {
    expect(
      await check(
        status(403, {
          message: 'Invalid Application-ID or API key',
          status: 403,
        })
      )
    ).toBe(false)
  })

  it('passes when Algolia answers', async () => {
    expect(await check(status(200, { hits: [], nbHits: 0 }))).toBe(true)
  })

  it('passes with a warning when no host answers', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    expect(await check({ status: 0, content: '', isTimedOut: false })).toBe(
      true
    )
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('passes with a warning when Algolia does not answer within the time limit, so the start goes on', async () => {
    jest.useFakeTimers()
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    send.mockImplementationOnce(() => new Promise<Answer>(() => {}))
    const result = check(status(200, { hits: [] }))
    await jest.advanceTimersByTimeAsync(ALGOLIA_CHECK_TIMEOUT_MS)
    expect(await result).toBe(true)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no answer'))
    jest.useRealTimers()
  })
})
