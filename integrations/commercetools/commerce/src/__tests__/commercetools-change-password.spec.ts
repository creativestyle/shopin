import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  CommercetoolsCustomerService,
  InvalidCurrentPasswordException,
} from '..'

const REQUEST = { currentPassword: 'old-password', newPassword: 'newpass123' }
const EMAIL = 'ada@example.com'

/** The shop's own client, recording each call in order; `fail`: the error a step rejects with. */
function createService(
  fail: Partial<Record<'login' | 'token' | 'reset', unknown>> = {}
) {
  const calls: [string, unknown][] = []
  const endpoint = (step: 'login' | 'token' | 'reset', body: object = {}) => ({
    post: (args: { body: unknown }) => ({
      execute: async () => {
        calls.push([step, args.body])
        if (fail[step]) {
          throw fail[step]
        }
        return { body }
      },
    }),
  })
  const client = {
    login: () => endpoint('login'),
    customers: () => ({
      passwordToken: () => endpoint('token', { value: 'one-time-token' }),
      passwordReset: () => endpoint('reset'),
    }),
  }
  const service = new CommercetoolsCustomerService(
    {} as never,
    { getClient: () => client } as never
  )
  mock.method(
    service,
    'getCurrentCustomer',
    async () => ({ email: EMAIL, version: 7 }) as never
  )
  return { service, calls }
}

const ctError = (statusCode: number, code: string, request?: object) => ({
  statusCode,
  body: { errors: [{ code }] },
  ...(request && { originalRequest: { body: request } }),
})

describe('CommercetoolsCustomerService.changeCustomerPassword', () => {
  it('checks the current password, then resets to the new one with a token of its own', async () => {
    const { service, calls } = createService()

    await service.changeCustomerPassword(REQUEST)

    const ttlMinutes = (calls[1]?.[1] as { ttlMinutes: number }).ttlMinutes
    assert.deepEqual(calls, [
      ['login', { email: EMAIL, password: 'old-password' }],
      ['token', { email: EMAIL, ttlMinutes }],
      ['reset', { tokenValue: 'one-time-token', newPassword: 'newpass123' }],
    ])
    assert.ok(ttlMinutes > 60, 'up to 60 minutes the message holds the token')
  })

  it('answers a wrong current password with its code and sends nothing after the check', async () => {
    const { service, calls } = createService({
      login: ctError(400, 'InvalidCredentials'),
    })

    await assert.rejects(
      service.changeCustomerPassword(REQUEST),
      InvalidCurrentPasswordException
    )
    assert.deepEqual(
      calls.map(([step]) => step),
      ['login']
    )
  })

  for (const [step, sent] of [
    ['login', ['login']],
    ['token', ['login', 'token']],
    ['reset', ['login', 'token', 'reset']],
  ] as const) {
    it(`fails when the ${step} call fails, without a retry or the passwords and token in the error`, async () => {
      const error = ctError(503, 'ServiceUnavailable', {
        ...REQUEST,
        tokenValue: 'one-time-token',
      })
      const { service, calls } = createService({ [step]: error })

      await assert.rejects(
        service.changeCustomerPassword(REQUEST),
        (thrown) => {
          assert.equal(thrown, error)
          assert.doesNotMatch(
            JSON.stringify(thrown),
            /old-password|newpass123|one-time-token/
          )
          return true
        }
      )
      assert.deepEqual(
        calls.map(([name]) => name),
        sent
      )
    })
  }
})
