import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { UnauthorizedException } from '@nestjs/common'
import {
  CommercetoolsEndSignInService,
  CommercetoolsErrorMatcher,
  CommercetoolsLogoutService,
  CommercetoolsRefreshTokenService,
} from '..'

const logger = { setContext: () => undefined, warn: () => undefined }

/** What the token endpoint throws for an answer of `status` with OAuth error `error`. */
const tokenError = (status: number, error: string) =>
  Object.assign(new Error(`${status} CT OAuth error: ${error}`), {
    statusCode: status,
    body: { error },
  })

function refreshAnswering(answer: () => Promise<unknown>) {
  return new CommercetoolsRefreshTokenService(
    { requestToken: answer } as never,
    logger as never,
    new CommercetoolsErrorMatcher()
  )
}

describe('commercetools refresh', () => {
  it('answers a refused grant (a deleted customer, a revoked or expired token) as unauthorized, so the session ends signed out', async () => {
    const refused = tokenError(400, 'invalid_grant')

    await assert.rejects(
      refreshAnswering(() => Promise.reject(refused)).refreshToken({
        refreshToken: 'gone',
      }),
      UnauthorizedException
    )
  })

  it('leaves an unavailable auth host as it is', async () => {
    const down = tokenError(503, 'unavailable')

    await assert.rejects(
      refreshAnswering(() => Promise.reject(down)).refreshToken({
        refreshToken: 'any',
      }),
      (error) => error === down
    )
  })
})

describe('commercetools endSignIn', () => {
  it('revokes the access and refresh token it is given', async () => {
    const revoked: [string, string][] = []
    const oauth = {
      revokeToken: async (token: string, hint: string) => {
        revoked.push([token, hint])
      },
    }
    const service = new CommercetoolsEndSignInService(
      new CommercetoolsLogoutService(oauth as never, logger as never)
    )

    await service.endSignIn({ accessToken: 'access', refreshToken: 'refresh' })

    assert.deepEqual(revoked.sort(), [
      ['access', 'access_token'],
      ['refresh', 'refresh_token'],
    ])
  })
})
