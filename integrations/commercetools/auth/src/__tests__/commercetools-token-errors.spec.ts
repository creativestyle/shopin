import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { integration } from '..'
import {
  classifyCommercetoolsError,
  COMMERCETOOLS_TIMEOUT_MS,
} from '@integrations/commercetools-core'
import { OAuthTokenService } from '../services/oauth-token.service'

/** What the token call throws when the auth host's `fetch` ends this way. */
async function tokenError(fetch: () => Promise<Response>): Promise<unknown> {
  const config = { getOrThrow: (key: string) => `${key}-value` }
  const service = new OAuthTokenService(config as never)
  const original = global.fetch
  global.fetch = fetch as typeof global.fetch
  try {
    return await service
      .requestToken({ grantType: 'client_credentials', formData: {} })
      .then(() => {
        throw new Error('expected the token call to fail')
      })
      .catch((error: unknown) => error)
  } finally {
    global.fetch = original
  }
}

const answer = (status: number, body: object) => () =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

/** Lets the pending promise work run: setImmediate stays on Node's own timers. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** What a token call settles to once the timeout has passed, when the auth host never answers. */
async function afterTimeout(
  call: (service: OAuthTokenService) => Promise<unknown>
) {
  mock.timers.enable({ apis: ['setTimeout'] })
  // AbortSignal.timeout runs on Node's own timers: the same timeout on the fake ones
  mock.method(AbortSignal, 'timeout', (ms: number) => {
    const controller = new AbortController()
    setTimeout(
      () => controller.abort(new DOMException('timed out', 'TimeoutError')),
      ms
    )
    return controller.signal
  })
  const original = global.fetch
  global.fetch = ((_: unknown, init?: { signal?: AbortSignal }) =>
    new Promise((_resolve, reject) =>
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    )) as typeof global.fetch
  try {
    const config = { getOrThrow: (key: string) => `${key}-value` }
    const result = call(new OAuthTokenService(config as never)).catch(
      (error: unknown) => error
    )
    await settle()
    mock.timers.tick(COMMERCETOOLS_TIMEOUT_MS)
    await settle()
    return await Promise.race([result, Promise.resolve('pending')])
  } finally {
    global.fetch = original
    mock.timers.reset()
    mock.restoreAll()
  }
}

describe('token calls the auth host never answers', () => {
  it('ends a token request as a timeout', async () => {
    const error = await afterTimeout((service) =>
      service.requestToken({ grantType: 'client_credentials', formData: {} })
    )

    assert.equal(classifyCommercetoolsError(error), 'timeout')
  })

  it('ends a token revocation as a timeout', async () => {
    const error = await afterTimeout((service) =>
      service.revokeToken('token', 'access_token')
    )

    assert.equal(classifyCommercetoolsError(error), 'timeout')
  })
})

describe('classifyCommercetoolsError on the token endpoint', () => {
  it('reads an unreachable auth host as unavailable', async () => {
    const error = await tokenError(() =>
      Promise.reject(new TypeError('fetch failed'))
    )

    assert.equal(classifyCommercetoolsError(error), 'unavailable')
  })

  it('reads a 503 from the auth host as unavailable', async () => {
    const error = await tokenError(answer(503, { error: 'unavailable' }))

    assert.equal(classifyCommercetoolsError(error), 'unavailable')
  })

  it('leaves rejected credentials to the sign-in flow', async () => {
    const error = await tokenError(answer(400, { error: 'invalid_grant' }))

    assert.equal(classifyCommercetoolsError(error), undefined)
  })
})

it('is the classifier the commercetools sign-in integration declares', () => {
  assert.equal(integration.classifyError, classifyCommercetoolsError)
})
