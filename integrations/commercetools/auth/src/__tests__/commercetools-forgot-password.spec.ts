import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { CommercetoolsGeneratePasswordTokenService } from '..'

/** The service over a client whose passwordToken().post().execute() is `execute`. */
function createService(execute: () => Promise<unknown>) {
  const post = mock.fn(() => ({ execute }))
  const client = { customers: () => ({ passwordToken: () => ({ post }) }) }
  const service = new CommercetoolsGeneratePasswordTokenService(
    { getClient: () => client } as never,
    { setContext: mock.fn(), error: mock.fn() } as never
  )
  return { service, post }
}

describe('CommercetoolsGeneratePasswordTokenService.forgotPassword', () => {
  it('creates a token for the address and keeps it on the server', async () => {
    const { service, post } = createService(async () => ({
      body: { value: 'secret-token' },
    }))

    assert.deepEqual(
      await service.forgotPassword({ email: 'john@example.com' }),
      { success: true }
    )
    assert.partialDeepStrictEqual(post.mock.calls[0]?.arguments, [
      { body: { email: 'john@example.com' } },
    ])
  })

  it('answers a plain failure for an unknown address', async () => {
    const { service } = createService(() => Promise.reject({ statusCode: 404 }))

    assert.deepEqual(
      await service.forgotPassword({ email: 'nobody@example.com' }),
      { success: false }
    )
  })
})
