import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { UnauthorizedException } from '@nestjs/common'
import { CommercetoolsLogoutService } from '../services/logout.service'
import { CommercetoolsRefreshTokenService } from '../services/refresh-token.service'
import { OAuthTokenService } from '../services/oauth-token.service'

const oauth = new OAuthTokenService({
  getOrThrow: (name: string) => `${name}-value`,
} as never)

/** The auth host's answers, by the token a form body holds (else the default). */
function authHost(
  status: (body: URLSearchParams) => number,
  body: object = {}
) {
  return mock.method(
    global,
    'fetch',
    async (_: unknown, init: { body?: unknown }) => {
      const form = new URLSearchParams(String(init.body))
      return new Response(JSON.stringify(body), { status: status(form) })
    }
  )
}
afterEach(() => mock.restoreAll())

const TOKENS = { accessToken: 'access-1', refreshToken: 'refresh-1' }

describe('commercetools sign-out', () => {
  for (const status of [400, 401, 503]) {
    it(`fails on a ${status}, with the other token still revoked and no token in the error`, async () => {
      const fetch = authHost((form) =>
        form.get('token') === 'access-1' ? status : 200
      )

      await assert.rejects(
        new CommercetoolsLogoutService(oauth).logout(TOKENS),
        (error: Error) => {
          assert.match(error.message, new RegExp(`^${status} `))
          assert.doesNotMatch(error.message, /access-1|refresh-1/)
          return true
        }
      )
      assert.deepEqual(
        fetch.mock.calls.map(({ arguments: [, init] }) =>
          new URLSearchParams(String(init?.body)).get('token')
        ),
        ['access-1', 'refresh-1']
      )
    })
  }

  it('succeeds when both are revoked, and asks nothing without tokens', async () => {
    const fetch = authHost(() => 200)
    const service = new CommercetoolsLogoutService(oauth)
    await service.logout({})
    assert.equal(fetch.mock.callCount(), 0)
    await service.logout(TOKENS)
    assert.equal(fetch.mock.callCount(), 2)
  })
})

describe('commercetools refresh', () => {
  const service = new CommercetoolsRefreshTokenService(oauth, {
    setContext: () => {},
  } as never)

  it('reads a refused refresh token as a session that is over', async () => {
    authHost(() => 400, { error: 'invalid_grant' })
    await assert.rejects(
      service.refreshToken({ refreshToken: 'refresh-1' }),
      UnauthorizedException
    )
  })

  it('passes any other refusal on as it is, such as a rejected API client', async () => {
    authHost(() => 401, { error: 'invalid_client' })
    await assert.rejects(
      service.refreshToken({ refreshToken: 'refresh-1' }),
      (error) =>
        !(error instanceof UnauthorizedException) &&
        (error as { statusCode: number }).statusCode === 401
    )
  })
})
