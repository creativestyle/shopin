import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { ConflictException } from '@nestjs/common'
import {
  CommercetoolsConfirmEmailService,
  CommercetoolsErrorMatcher,
  CommercetoolsRegisterService,
  CommercetoolsResetPasswordService,
} from '..'
import { ConfirmEmailResponseSchema } from '@core/contracts/auth/confirm-email'
import { ResetPasswordResponseSchema } from '@core/contracts/auth/reset-password'

const REQUEST = {
  email: 'john@example.com',
  password: 'secret123',
  firstName: 'John',
  lastName: 'Doe',
  acceptTerms: true,
}

/** An execute() that rejects with `error`, as the platform call would. */
const rejecting = (error: unknown) => () => Promise.reject(error)

/** Sign-ups made with a token (me().signup()): whose token, and the draft; and the error the next one rejects with. */
const signups: { token: string | undefined; body: unknown }[] = []
let signupError: unknown

// The package's index re-exports createTokenClient as a getter that reads the defining module on every call
const tokenClientModule: {
  createTokenClient: (options: { accessToken: string | undefined }) => unknown
} = createRequire(__filename)(
  join(
    dirname(require.resolve('@integrations/commercetools-core')),
    'token-client.js'
  )
)
mock.method(
  tokenClientModule,
  'createTokenClient',
  ({ accessToken }: { accessToken: string | undefined }) => ({
    me: () => ({
      signup: () => ({
        post: ({ body }: { body: unknown }) => ({
          execute: async () => {
            signups.push({ token: accessToken, body })
            if (signupError) {
              throw signupError
            }
            return { body: {} }
          },
        }),
      }),
    }),
  })
)

/** The service and its project-API sign-ups, with a session: a guest's, a customer's, or none. */
function createService(
  execute: () => Promise<unknown>,
  session?: { token: string; signedIn: boolean }
) {
  const posted: unknown[] = []
  const post = ({ body }: { body: unknown }) => ({
    execute: () => {
      posted.push(body)
      return execute()
    },
  })
  const client = { customers: () => ({ post }) }
  const service = new CommercetoolsRegisterService(
    client as never,
    { getProjectKey: () => 'shop' } as never,
    { getOrThrow: () => 'https://api.example' } as never,
    {
      getAccessToken: async () => session?.token,
      getAuthStatus: async () => session?.signedIn,
    } as never
  )
  return { service, posted }
}

const created = async () => ({ body: {} })

describe('CommercetoolsRegisterService.register', () => {
  it("signs a guest up with the guest's own token, so what the guest owns becomes the account's", async () => {
    signups.length = 0
    const { service, posted } = createService(created, {
      token: 'guest-token',
      signedIn: false,
    })

    const result = await service.register({ ...REQUEST, dateOfBirth: '' })

    assert.deepEqual(result, { success: true, guestTakenOver: true })
    assert.deepEqual(signups, [
      {
        token: 'guest-token',
        body: {
          email: REQUEST.email,
          password: REQUEST.password,
          firstName: REQUEST.firstName,
          lastName: REQUEST.lastName,
        },
      },
    ])
    assert.deepEqual(posted, [])
  })

  it("signs up through the project API without a session, or from a customer's", async () => {
    signups.length = 0
    const guestless = createService(created)
    const customer = createService(created, {
      token: 'customer-token',
      signedIn: true,
    })

    // the BFF keeps the session: nothing was taken over
    assert.deepEqual(await guestless.service.register(REQUEST), {
      success: true,
    })
    assert.deepEqual(await customer.service.register(REQUEST), {
      success: true,
    })
    assert.deepEqual(signups, [])
    assert.equal(guestless.posted.length, 1)
    assert.equal(customer.posted.length, 1)
  })

  it('maps DuplicateField on email to ConflictException', async () => {
    const { service } = createService(
      rejecting({
        statusCode: 400,
        body: { errors: [{ code: 'DuplicateField', field: 'email' }] },
      })
    )

    await assert.rejects(service.register(REQUEST), ConflictException)
  })

  it("maps DuplicateField on email to ConflictException when signing up with the guest's token too", async () => {
    signupError = {
      statusCode: 400,
      body: { errors: [{ code: 'DuplicateField', field: 'email' }] },
    }
    const { service } = createService(created, {
      token: 'guest-token',
      signedIn: false,
    })

    try {
      await assert.rejects(service.register(REQUEST), ConflictException)
    } finally {
      signupError = undefined
    }
  })

  it('rethrows a bare 409 unchanged', async () => {
    const error = { statusCode: 409 }
    const { service } = createService(rejecting(error))

    await assert.rejects(service.register(REQUEST), (thrown) => {
      assert.equal(thrown, error)
      return true
    })
  })
})

const TOKEN_NOT_FOUND = {
  statusCode: 404,
  body: { errors: [{ code: 'ResourceNotFound' }] },
}

describe('CommercetoolsErrorMatcher.isInvalidTokenError', () => {
  const matcher = new CommercetoolsErrorMatcher()

  it('matches 404 ResourceNotFound', () => {
    assert.equal(matcher.isInvalidTokenError(TOKEN_NOT_FOUND), true)
  })

  it('ignores 404 with another code or no body', () => {
    assert.equal(
      matcher.isInvalidTokenError({
        statusCode: 404,
        body: { errors: [{ code: 'Other' }] },
      }),
      false
    )
    assert.equal(matcher.isInvalidTokenError({ statusCode: 404 }), false)
  })

  it('matches 400 InvalidToken', () => {
    assert.equal(
      matcher.isInvalidTokenError({
        statusCode: 400,
        body: { errors: [{ code: 'InvalidToken' }] },
      }),
      true
    )
  })

  it('ignores 400 ExpiredCustomerPasswordToken', () => {
    assert.equal(
      matcher.isInvalidTokenError({
        statusCode: 400,
        body: { errors: [{ code: 'ExpiredCustomerPasswordToken' }] },
      }),
      false
    )
  })
})

function createTokenServiceDeps(
  endpoint: 'emailConfirm' | 'passwordReset',
  execute: () => Promise<unknown>
) {
  const post = () => ({ execute })
  const client = { customers: () => ({ [endpoint]: () => ({ post }) }) }
  const serverClientService = { getClient: () => client }
  const logger = { setContext: mock.fn(), error: mock.fn() }
  return {
    args: [
      serverClientService as never,
      logger as never,
      new CommercetoolsErrorMatcher(),
    ] as const,
    logger,
  }
}

describe('CommercetoolsConfirmEmailService.confirmEmail', () => {
  it('maps a spent or unknown token to token_invalid without logging', async () => {
    const { args, logger } = createTokenServiceDeps(
      'emailConfirm',
      rejecting(TOKEN_NOT_FOUND)
    )
    const service = new CommercetoolsConfirmEmailService(...args)

    assert.deepEqual(await service.confirmEmail({ tokenValue: 'abc' }), {
      success: false,
      statusCode: 400,
      message: 'token_invalid',
    })
    assert.equal(logger.error.mock.callCount(), 0)
  })

  it('logs and returns a plain failure for unrelated errors', async () => {
    const { args, logger } = createTokenServiceDeps(
      'emailConfirm',
      rejecting(new Error('network'))
    )
    const service = new CommercetoolsConfirmEmailService(...args)

    assert.deepEqual(await service.confirmEmail({ tokenValue: 'abc' }), {
      success: false,
    })
    assert.ok(logger.error.mock.callCount() > 0)
  })

  it('maps an expired email token to token_expired', async () => {
    const { args } = createTokenServiceDeps(
      'emailConfirm',
      rejecting({
        statusCode: 400,
        body: { errors: [{ code: 'ExpiredCustomerEmailToken' }] },
      })
    )
    const service = new CommercetoolsConfirmEmailService(...args)

    assert.deepEqual(await service.confirmEmail({ tokenValue: 'abc' }), {
      success: false,
      statusCode: 400,
      message: 'token_expired',
    })
  })
})

describe('CommercetoolsResetPasswordService.resetPassword', () => {
  it('maps a spent or unknown token to token_invalid without logging', async () => {
    const { args, logger } = createTokenServiceDeps(
      'passwordReset',
      rejecting(TOKEN_NOT_FOUND)
    )
    const service = new CommercetoolsResetPasswordService(...args)

    assert.deepEqual(
      await service.resetPassword({
        tokenValue: 'abc',
        newPassword: 'secret123',
      }),
      {
        success: false,
        statusCode: 400,
        message: 'token_invalid',
      }
    )
    assert.equal(logger.error.mock.callCount(), 0)
  })

  it('maps an expired password token to token_expired', async () => {
    const { args } = createTokenServiceDeps(
      'passwordReset',
      rejecting({
        statusCode: 400,
        body: { errors: [{ code: 'ExpiredCustomerPasswordToken' }] },
      })
    )
    const service = new CommercetoolsResetPasswordService(...args)

    assert.deepEqual(
      await service.resetPassword({
        tokenValue: 'abc',
        newPassword: 'secret123',
      }),
      {
        success: false,
        statusCode: 400,
        message: 'token_expired',
      }
    )
  })

  it('logs and returns a plain failure for unrelated errors', async () => {
    const { args, logger } = createTokenServiceDeps(
      'passwordReset',
      rejecting(new Error('network'))
    )
    const service = new CommercetoolsResetPasswordService(...args)

    assert.deepEqual(
      await service.resetPassword({
        tokenValue: 'abc',
        newPassword: 'secret123',
      }),
      { success: false }
    )
    assert.ok(logger.error.mock.callCount() > 0)
  })
})

for (const [name, schema] of [
  ['ConfirmEmailResponseSchema', ConfirmEmailResponseSchema],
  ['ResetPasswordResponseSchema', ResetPasswordResponseSchema],
] as const) {
  describe(`${name} message`, () => {
    for (const message of ['token_expired', 'token_invalid']) {
      it(`accepts ${message}`, () => {
        assert.equal(
          schema.safeParse({ success: false, message }).success,
          true
        )
      })
    }

    it('rejects any other value', () => {
      assert.equal(
        schema.safeParse({ success: false, message: 'token_used' }).success,
        false
      )
    })
  })
}
