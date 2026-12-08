import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith, outcomes } from '@core/contracts/testing/mock-calls'
import {
  CommercetoolsCustomerService,
  InvalidCurrentPasswordException,
} from '..'

const REQUEST = { currentPassword: 'old-password', newPassword: 'newpass123' }

function createService(execute: ReturnType<typeof outcomes>) {
  const post = mock.fn<(request: unknown) => { execute: typeof execute }>(
    () => ({
      execute,
    })
  )
  const client = { me: () => ({ password: () => ({ post }) }) }
  const userClientService = { getClient: async () => client }
  const service = new CommercetoolsCustomerService(
    userClientService as never,
    {} as never
  )
  const getCurrentCustomer = mock.method(
    service,
    'getCurrentCustomer',
    async () => ({ version: 7 }) as never
  )
  return { service, post, getCurrentCustomer }
}

function ctError(statusCode: number, code?: string) {
  return {
    statusCode,
    body: { errors: code ? [{ code }] : [] },
  }
}

describe('CommercetoolsCustomerService.changeCustomerPassword', () => {
  it('sends both passwords with the current customer version', async () => {
    const { service, post } = createService(outcomes({ resolve: {} }))

    await service.changeCustomerPassword(REQUEST)

    assert.ok(calledWith(post, { body: { ...REQUEST, version: 7 } }))
  })

  it('maps 400 InvalidCurrentPassword to InvalidCurrentPasswordException', async () => {
    const { service } = createService(
      outcomes({ reject: ctError(400, 'InvalidCurrentPassword') })
    )

    await assert.rejects(
      service.changeCustomerPassword(REQUEST),
      InvalidCurrentPasswordException
    )
  })

  for (const [name, error] of [
    ['400 with another code', ctError(400, 'InvalidField')],
    ['400 without errors', ctError(400)],
    ['401 with InvalidCurrentPassword', ctError(401, 'InvalidCurrentPassword')],
    ['409 with another code', ctError(409, 'DuplicateField')],
    ['a network error', new Error('ECONNRESET')],
  ] as const) {
    it(`rethrows ${name} unchanged without retrying`, async () => {
      const execute = outcomes({ reject: error })
      const { service } = createService(execute)

      await assert.rejects(
        service.changeCustomerPassword(REQUEST),
        (thrown) => {
          assert.equal(thrown, error)
          return true
        }
      )
      assert.equal(execute.mock.callCount(), 1)
    })
  }

  describe('on 409 ConcurrentModification', () => {
    const conflict = ctError(409, 'ConcurrentModification')

    it('retries once with a freshly read version', async () => {
      const { service, post, getCurrentCustomer } = createService(
        outcomes({ reject: conflict }, { resolve: {} })
      )
      getCurrentCustomer.mock.mockImplementationOnce(
        async () => ({ version: 7 }) as never,
        0
      )
      getCurrentCustomer.mock.mockImplementationOnce(
        async () => ({ version: 8 }) as never,
        1
      )

      assert.equal(await service.changeCustomerPassword(REQUEST), undefined)

      assert.equal(post.mock.callCount(), 2)
      assert.deepEqual(post.mock.calls.at(-1)?.arguments, [
        { body: { ...REQUEST, version: 8 } },
      ])
    })

    it('still maps a wrong current password on the retry', async () => {
      const { service } = createService(
        outcomes(
          { reject: conflict },
          { reject: ctError(400, 'InvalidCurrentPassword') }
        )
      )

      await assert.rejects(
        service.changeCustomerPassword(REQUEST),
        InvalidCurrentPasswordException
      )
    })

    it('rethrows a second 409 without retrying again', async () => {
      const execute = outcomes({ reject: conflict })
      const { service } = createService(execute)

      await assert.rejects(
        service.changeCustomerPassword(REQUEST),
        (thrown) => {
          assert.equal(thrown, conflict)
          return true
        }
      )
      assert.equal(execute.mock.callCount(), 2)
    })
  })
})
