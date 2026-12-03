import { ConfigService } from '@nestjs/config'
import { classifyCommercetoolsError } from '../errors'
import { ServerClientService } from '../server-client.service'
import { createTokenClient } from '../token-client'
import { COMMERCETOOLS_TIMEOUT_MS, type Client } from '../client'

const API = 'https://api.example.test'
const AUTH = 'https://auth.example.test'

/** A call that never gets an answer: it ends only when aborted, the way fetch does. */
const noAnswer = (init?: { signal?: AbortSignal }) =>
  new Promise<Response>((_, reject) =>
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  )

/** A platform that answers tokens at once and never answers the API call. */
const silentApi = (url: string, init?: { signal?: AbortSignal }) =>
  url.startsWith(AUTH)
    ? Promise.resolve(
        Response.json({ access_token: 'token', expires_in: 3600 })
      )
    : noAnswer(init)

/** A platform whose token host never answers. */
const silentAuth = (url: string, init?: { signal?: AbortSignal }) =>
  url.startsWith(AUTH) ? noAnswer(init) : silentApi(url, init)

const env: Record<string, string> = {
  COMMERCETOOLS_CLIENT_ID: 'id',
  COMMERCETOOLS_CLIENT_SECRET: 'secret',
  COMMERCETOOLS_PROJECT_KEY: 'project',
  COMMERCETOOLS_API_URL: API,
  COMMERCETOOLS_AUTH_URL: AUTH,
}
const serverClient = () =>
  new ServerClientService({
    getOrThrow: (key: string) => env[key],
  } as unknown as ConfigService).getClient()

/** What the call has settled to once the timeout has passed: its error, or 'pending'. */
async function afterTimeout(client: Client): Promise<unknown> {
  const call = client
    .products()
    .get()
    .execute()
    .catch((error: unknown) => error)
  await jest.advanceTimersByTimeAsync(COMMERCETOOLS_TIMEOUT_MS)
  return Promise.race([call, Promise.resolve('pending')])
}

describe('commercetools request timeout', () => {
  const original = global.fetch
  beforeEach(() => {
    jest.useFakeTimers()
    global.fetch = silentApi as unknown as typeof fetch
    // AbortSignal.timeout runs on Node's own timers: the same timeout on the fake ones
    jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController()
      setTimeout(
        () => controller.abort(new DOMException('timed out', 'TimeoutError')),
        ms
      )
      return controller.signal
    })
  })
  afterEach(() => {
    global.fetch = original
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  it('ends a server call the platform never answers as a timeout', async () => {
    expect(classifyCommercetoolsError(await afterTimeout(serverClient()))).toBe(
      'timeout'
    )
  })

  it('ends a server call whose token host never answers as a timeout', async () => {
    global.fetch = silentAuth as unknown as typeof fetch

    expect(classifyCommercetoolsError(await afterTimeout(serverClient()))).toBe(
      'timeout'
    )
  })

  it('ends a shopper call the platform never answers as a timeout', async () => {
    const client = createTokenClient({
      accessToken: 'token',
      apiUrl: API,
      projectKey: 'project',
    })

    expect(classifyCommercetoolsError(await afterTimeout(client))).toBe(
      'timeout'
    )
  })
})
