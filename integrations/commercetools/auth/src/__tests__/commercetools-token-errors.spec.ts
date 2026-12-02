import { integration } from '..'
import { classifyCommercetoolsError } from '@integrations/commercetools-core'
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

describe('classifyCommercetoolsError on the token endpoint', () => {
  it('reads an unreachable auth host as unavailable', async () => {
    const error = await tokenError(() =>
      Promise.reject(new TypeError('fetch failed'))
    )

    expect(classifyCommercetoolsError(error)).toBe('unavailable')
  })

  it('reads a 503 from the auth host as unavailable', async () => {
    const error = await tokenError(answer(503, { error: 'unavailable' }))

    expect(classifyCommercetoolsError(error)).toBe('unavailable')
  })

  it('leaves rejected credentials to the sign-in flow', async () => {
    const error = await tokenError(answer(400, { error: 'invalid_grant' }))

    expect(classifyCommercetoolsError(error)).toBeUndefined()
  })
})

it('is the classifier the commercetools sign-in integration declares', () => {
  expect(integration.classifyError).toBe(classifyCommercetoolsError)
})
