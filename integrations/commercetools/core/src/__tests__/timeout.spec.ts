import { describe, it, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { ConfigService } from '@nestjs/config'
import { hungCallContract } from '@core/integration-kit/testing'
import { classifyCommercetoolsError } from '../errors'
import { ServerClientService } from '../server-client.service'
import { createTokenClient } from '../token-client'
import {
  COMMERCETOOLS_QUERY_TIMEOUT_MS,
  COMMERCETOOLS_READ_BY_ID_TIMEOUT_MS,
  COMMERCETOOLS_TIMEOUT_MS,
  type Client,
} from '../client'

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

/** A platform that sends its answer's headers and then nothing more. */
const stalledBody = async (_url: string, init?: { signal?: AbortSignal }) =>
  new Response(
    new ReadableStream({
      start: (body) =>
        init?.signal?.addEventListener('abort', () =>
          body.error(init.signal?.reason)
        ),
    }),
    { headers: { 'content-type': 'application/json' } }
  )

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

const shopperClient = () =>
  createTokenClient({
    accessToken: 'token',
    apiUrl: API,
    projectKey: 'project',
  })

const settle = () => new Promise((resolve) => setImmediate(resolve))

/** Lets time pass on the fake timers; setImmediate stays on Node's own, for the pending promise work. */
async function pass(ms: number): Promise<void> {
  await settle()
  mock.timers.tick(ms)
  await settle()
}

const ID = '5a1c1f0e-6d0f-4b43-9a5e-0a5b3f4c2d11'
const hungCall = (call: () => Promise<unknown>, timeoutMs: number) =>
  hungCallContract({
    call,
    classifyError: classifyCommercetoolsError,
    timeoutMs,
    pass,
  })
const readById = (client: Client) =>
  client.products().withId({ ID }).get().execute()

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

  const cases: [string, number, () => Promise<unknown>][] = [
    [
      'a read by id',
      COMMERCETOOLS_READ_BY_ID_TIMEOUT_MS,
      () => readById(serverClient()),
    ],
    [
      'a predicate query',
      COMMERCETOOLS_QUERY_TIMEOUT_MS,
      () =>
        serverClient()
          .products()
          .get({ queryArgs: { where: 'key="shirt"' } })
          .execute(),
    ],
    [
      'a Product Search query',
      COMMERCETOOLS_QUERY_TIMEOUT_MS,
      () => serverClient().products().search().post({ body: {} }).execute(),
    ],
    [
      'a cart write',
      COMMERCETOOLS_TIMEOUT_MS,
      () =>
        serverClient()
          .carts()
          .withId({ ID })
          .post({ body: { version: 1, actions: [] } })
          .execute(),
    ],
    [
      "a shopper's read by id",
      COMMERCETOOLS_READ_BY_ID_TIMEOUT_MS,
      () => readById(shopperClient()),
    ],
  ]
  for (const [name, timeoutMs, call] of cases) {
    it(`ends ${name} the platform never answers at its timeout`, async () => {
      assert.deepEqual(await hungCall(call, timeoutMs), [])
    })
  }

  it('ends a server call whose token host never answers at the token timeout', async () => {
    global.fetch = silentAuth as unknown as typeof fetch

    assert.deepEqual(
      await hungCall(() => readById(serverClient()), COMMERCETOOLS_TIMEOUT_MS),
      []
    )
  })

  it('ends a call whose body never comes at its timeout', async () => {
    global.fetch = stalledBody as unknown as typeof fetch

    assert.deepEqual(
      await hungCall(
        () => readById(shopperClient()),
        COMMERCETOOLS_READ_BY_ID_TIMEOUT_MS
      ),
      []
    )
  })
})
