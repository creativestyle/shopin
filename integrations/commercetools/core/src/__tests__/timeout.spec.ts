import { describe, it, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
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

/** Lets the pending promise work run: setImmediate stays on Node's own timers. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** What the call has settled to once the timeout has passed: its error, or 'pending'. */
async function afterTimeout(client: Client): Promise<unknown> {
  const call = client
    .products()
    .get()
    .execute()
    .catch((error: unknown) => error)
  await settle()
  mock.timers.tick(COMMERCETOOLS_TIMEOUT_MS)
  await settle()
  return Promise.race([call, Promise.resolve('pending')])
}

describe('commercetools request timeout', () => {
  const original = global.fetch
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] })
    global.fetch = silentApi as unknown as typeof fetch
    // AbortSignal.timeout runs on Node's own timers: the same timeout on the fake ones
    mock.method(AbortSignal, 'timeout', (ms: number) => {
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
    mock.timers.reset()
    mock.restoreAll()
  })

  it('ends a server call the platform never answers as a timeout', async () => {
    assert.equal(
      classifyCommercetoolsError(await afterTimeout(serverClient())),
      'timeout'
    )
  })

  it('ends a server call whose token host never answers as a timeout', async () => {
    global.fetch = silentAuth as unknown as typeof fetch

    assert.equal(
      classifyCommercetoolsError(await afterTimeout(serverClient())),
      'timeout'
    )
  })

  it('ends a shopper call the platform never answers as a timeout', async () => {
    const client = createTokenClient({
      accessToken: 'token',
      apiUrl: API,
      projectKey: 'project',
    })

    assert.equal(
      classifyCommercetoolsError(await afterTimeout(client)),
      'timeout'
    )
  })
})
