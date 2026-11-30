/**
 * commercetools' API errors as the shopper gets them: the commerce port translates them itself (criterion: each
 * integration turns its platform's errors into 404, 409, a request-caused 4xx, 502-504), never the platform's text.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { format } from 'node:util'
import core from '@integrations/commercetools-core'
import commerce from '../dist/parts/commerce.js'

const { commercetoolsErrorMeaning, ServerClientService } = core

/** The real SDK's error when the platform answers `answer(url)`: the server client's first call, its token first. */
async function sdkErrorFor(answer) {
  const real = globalThis.fetch
  globalThis.fetch = async (url) => answer(String(url))
  try {
    await new ServerClientService({
      projectKey: 'proj',
      clientId: 'id',
      clientSecret: 'secret',
      apiUrl: 'https://api.fake.invalid',
      authUrl: 'https://auth.fake.invalid',
    })
      .getClient()
      .get()
      .execute()
  } catch (error) {
    return error
  } finally {
    globalThis.fetch = real
  }
  assert.fail('the call did not fail')
}
const { commercePort } = commerce

const sdkError = (statusCode, message = 'platform detail') =>
  Object.assign(new Error(message), {
    statusCode,
    body: { statusCode, message },
  })

describe('commercetools errors', () => {
  for (const [status, meaning, why] of [
    [
      400,
      { status: 400 },
      'a page beyond the searchable range: the request caused it',
    ],
    [401, { status: 401 }, 'an expired shopper token: renewed by the BFF'],
    [404, { status: 404 }, 'not found'],
    [409, { status: 409 }, 'changed meanwhile'],
    [500, { status: 502 }, 'the platform failed'],
    [502, { status: 502 }, 'the platform failed'],
    [503, { status: 503 }, 'unavailable'],
    [504, { status: 504 }, 'timed out'],
  ]) {
    it(format('%i → %o (%s)', status, meaning, why), () => {
      assert.deepEqual(commercetoolsErrorMeaning(sdkError(status)), meaning)
    })
  }

  it('403 for a token of the wrong grant stays 403; any other 403 (a missing scope) is the setup: 502', () => {
    assert.deepEqual(
      commercetoolsErrorMeaning(
        sdkError(
          403,
          'This endpoint requires an access token issued with the Resource Owner Password Credentials Grant'
        )
      ),
      { status: 403 }
    )
    assert.deepEqual(
      commercetoolsErrorMeaning(sdkError(403, 'insufficient_scope')),
      {
        status: 502,
        message: 'The platform refused the request',
      }
    )
  })

  // the SDK takes a token answer's status from its body only, so an outage page or `{}` loses the 503
  it('a token request answered 5xx without commercetools JSON (the SDK loses the status) → 502', async () => {
    const error = await sdkErrorFor(() => new Response('{}', { status: 503 }))
    assert.equal(error.statusCode, undefined)
    assert.deepEqual(commercetoolsErrorMeaning(error), { status: 502 })
  })

  it('an API call answered 503 after a good token keeps its 503', async () => {
    const error = await sdkErrorFor((url) =>
      url.endsWith('/oauth/token')
        ? Response.json({ access_token: 't', expires_in: 3600 })
        : new Response('{}', { status: 503 })
    )
    assert.deepEqual(commercetoolsErrorMeaning(error), { status: 503 })
  })

  // the SDK wraps an API call's network failure ({ body: null, error: NetworkError }); the BFF's own check cannot see it
  for (const [what, fetchError, meaning] of [
    [
      'a refused connection',
      new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect ECONNREFUSED'), {
          code: 'ECONNREFUSED',
        }),
      }),
      { status: 503 },
    ],
    [
      'a connection timeout',
      new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect timeout'), {
          code: 'UND_ERR_CONNECT_TIMEOUT',
        }),
      }),
      { status: 504 },
    ],
    [
      'an aborted request',
      new DOMException('aborted', 'TimeoutError'),
      { status: 504 },
    ],
  ]) {
    it(
      format(
        'an API call after a good token that meets %s → %o',
        what,
        meaning
      ),
      async () => {
        const error = await sdkErrorFor((url) => {
          if (url.endsWith('/oauth/token')) {
            return Response.json({ access_token: 't', expires_in: 3600 })
          }
          throw fetchError
        })
        assert.deepEqual(commercetoolsErrorMeaning(error), meaning)
      }
    )
  }

  it('a network failure or a bug is left to the BFF', () => {
    assert.equal(
      commercetoolsErrorMeaning(new TypeError('fetch failed')),
      undefined
    )
    assert.equal(commercetoolsErrorMeaning(undefined), undefined)
  })

  it('the commerce port declares it', () => {
    assert.equal(commercePort().errors, commercetoolsErrorMeaning)
  })
})
