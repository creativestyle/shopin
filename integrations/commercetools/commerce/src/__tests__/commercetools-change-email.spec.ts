import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith, outcomes } from '@core/contracts/testing/mock-calls'
import {
  CommercetoolsCustomerService,
  EmailInUseException,
  EmailUnchangedException,
  InvalidCurrentPasswordException,
} from '..'

const CURRENT = { id: 'c1', email: 'John@example.com', version: 7 }
const REQUEST = { email: 'new@example.com', currentPassword: 'secret123' }

const UPDATED_BODY = {
  id: 'c1',
  email: 'new@example.com',
  version: 8,
  isEmailVerified: false,
}

function createService({
  login = outcomes({ resolve: {} }),
  execute = outcomes({ resolve: { body: UPDATED_BODY } }),
} = {}) {
  const post = mock.fn<(request: unknown) => { execute: typeof execute }>(
    () => ({
      execute,
    })
  )
  const userClient = { me: () => ({ post }) }
  const userClientService = {
    getClient: async () => userClient,
  }
  const loginPost = mock.fn<(request: unknown) => { execute: typeof login }>(
    () => ({
      execute: login,
    })
  )
  const serverClientService = {
    getClient: () => ({ login: () => ({ post: loginPost }) }),
  }
  const service = new CommercetoolsCustomerService(
    userClientService as never,
    serverClientService as never
  )
  const getCurrentCustomer = mock.method(
    service,
    'getCurrentCustomer',
    async () => CURRENT as never
  )
  return { service, post, loginPost, execute, getCurrentCustomer }
}

function ctError(statusCode: number, code: string, field?: string) {
  return { statusCode, body: { errors: [{ code, field }] } }
}

describe('CommercetoolsCustomerService.changeCustomerEmail', () => {
  it('checks the current password against the current email', async () => {
    const { service, loginPost } = createService()

    await service.changeCustomerEmail(REQUEST)

    assert.ok(
      calledWith(loginPost, {
        body: { email: CURRENT.email, password: REQUEST.currentPassword },
      })
    )
  })

  it('sends exactly one changeEmail with the current version', async () => {
    const { service, post } = createService()

    const result = await service.changeCustomerEmail(REQUEST)

    assert.ok(
      calledWith(post, {
        body: {
          actions: [{ action: 'changeEmail', email: REQUEST.email }],
          version: 7,
        },
      })
    )
    assert.partialDeepStrictEqual(result, {
      email: 'new@example.com',
      isEmailVerified: false,
    })
  })

  it('throws InvalidCurrentPasswordException and does not change the email on a wrong password', async () => {
    const { service, post } = createService({
      login: outcomes({ reject: ctError(400, 'InvalidCredentials') }),
    })

    await assert.rejects(
      service.changeCustomerEmail(REQUEST),
      InvalidCurrentPasswordException
    )
    assert.equal(post.mock.callCount(), 0)
  })

  it('rethrows other sign-in failures unchanged', async () => {
    const error = new Error('ECONNRESET')
    const { service, post } = createService({
      login: outcomes({ reject: error }),
    })

    await assert.rejects(service.changeCustomerEmail(REQUEST), (thrown) => {
      assert.equal(thrown, error)
      return true
    })
    assert.equal(post.mock.callCount(), 0)
  })

  for (const [name, email] of [
    ['the same email', CURRENT.email],
    ['a change in letter case only', 'john@EXAMPLE.com'],
  ]) {
    it(`rejects ${name} with EmailUnchangedException so verification is not reset`, async () => {
      const { service, post } = createService()

      await assert.rejects(
        service.changeCustomerEmail({ ...REQUEST, email: email! }),
        EmailUnchangedException
      )
      assert.equal(post.mock.callCount(), 0)
    })
  }

  it('maps DuplicateField on email to EmailInUseException', async () => {
    const { service } = createService({
      execute: outcomes({ reject: ctError(400, 'DuplicateField', 'email') }),
    })

    await assert.rejects(
      service.changeCustomerEmail(REQUEST),
      EmailInUseException
    )
  })

  describe('on 409 ConcurrentModification', () => {
    const conflict = ctError(409, 'ConcurrentModification')

    it('retries once with a freshly read version', async () => {
      const { service, post, getCurrentCustomer } = createService({
        execute: outcomes(
          { reject: conflict },
          { resolve: { body: UPDATED_BODY } }
        ),
      })
      getCurrentCustomer.mock.mockImplementationOnce(
        async () => CURRENT as never,
        0
      )
      getCurrentCustomer.mock.mockImplementationOnce(
        async () => ({ ...CURRENT, version: 8 }) as never,
        1
      )

      assert.partialDeepStrictEqual(
        await service.changeCustomerEmail(REQUEST),
        { email: 'new@example.com' }
      )

      assert.equal(post.mock.callCount(), 2)
      assert.deepEqual(post.mock.calls.at(-1)?.arguments, [
        {
          body: {
            actions: [{ action: 'changeEmail', email: REQUEST.email }],
            version: 8,
          },
        },
      ])
    })

    it('still maps a taken email on the retry', async () => {
      const { service } = createService({
        execute: outcomes(
          { reject: conflict },
          { reject: ctError(400, 'DuplicateField', 'email') }
        ),
      })

      await assert.rejects(
        service.changeCustomerEmail(REQUEST),
        EmailInUseException
      )
    })

    it('rethrows a second 409 unchanged without retrying again', async () => {
      const execute = outcomes({ reject: conflict })
      const { service } = createService({ execute })

      await assert.rejects(service.changeCustomerEmail(REQUEST), (thrown) => {
        assert.equal(thrown, conflict)
        return true
      })
      assert.equal(execute.mock.callCount(), 2)
    })
  })

  it('does not retry a taken email', async () => {
    const execute = outcomes({
      reject: ctError(409, 'DuplicateField', 'email'),
    })
    const { service } = createService({ execute })

    await assert.rejects(
      service.changeCustomerEmail(REQUEST),
      EmailInUseException
    )
    assert.equal(execute.mock.callCount(), 1)
  })
})
