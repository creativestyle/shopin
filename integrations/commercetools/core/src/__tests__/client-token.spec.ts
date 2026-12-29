import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { CommercetoolsClientToken, requestClientToken } from '../client-token'

const config = {
  getOrThrow: <T>(name: string) =>
    ({
      COMMERCETOOLS_CLIENT_ID: 'id',
      COMMERCETOOLS_CLIENT_SECRET: 'secret',
      COMMERCETOOLS_AUTH_URL: 'https://auth.example',
    })[name] as T,
}
const answering = (status: number, body: unknown = {}) =>
  mock.fn<
    (
      url: string,
      init: { body?: unknown; signal?: unknown }
    ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>
  >(async () => ({
    ok: status < 300,
    status,
    json: async () => body,
  }))

describe("the API client's token at start", () => {
  afterEach(() => mock.restoreAll())
  const silenceWarnings = () => mock.method(Logger.prototype, 'warn', () => {})

  for (const status of [401, 400]) {
    it(`a ${status} is a rejection of the credentials`, async () => {
      silenceWarnings()
      assert.equal(
        await requestClientToken(
          config,
          answering(status, { error: 'invalid_client' }) as never
        ),
        'rejected'
      )
    })
  }

  it('an accepted client answers its scope', async () => {
    const fetchToken = answering(200, { scope: 'view_products:shop' })
    assert.deepEqual(await requestClientToken(config, fetchToken as never), {
      scope: 'view_products:shop',
    })
    const [url, init] = fetchToken.mock.calls[0].arguments
    assert.equal(url, 'https://auth.example/oauth/token')
    assert.equal(init.body, 'grant_type=client_credentials')
    assert.ok(init.signal instanceof AbortSignal)
  })

  it('no answer is no rejection: a network error or a server error is a warning', async () => {
    const warn = silenceWarnings()
    const failing = mock.fn(async () => {
      throw new TypeError('fetch failed')
    })
    assert.equal(await requestClientToken(config, failing as never), undefined)
    assert.equal(
      await requestClientToken(config, answering(503) as never),
      undefined
    )
    assert.equal(warn.mock.callCount(), 2)
  })

  it('logs a failed check with its error, keeping the error text out of the message', async () => {
    const warn = silenceWarnings()
    const failure = new Error('Jane Doe, +49 170 1234567: request failed')
    const failing = mock.fn(async () => {
      throw failure
    })
    await requestClientToken(config, failing as never)
    assert.deepEqual(warn.mock.calls[0].arguments, [
      { err: failure },
      'Could not check the commercetools credentials at start',
    ])
  })
})

describe('the start-up check commerce and sign-in share', () => {
  afterEach(() => mock.restoreAll())

  it('asks commercetools once, for every part that checks', async () => {
    const fetchToken = mock.method(globalThis, 'fetch', async () =>
      Response.json({ scope: 'view_products:shop' })
    )
    const token = new CommercetoolsClientToken(config as never)
    assert.deepEqual(await Promise.all([token.check(), token.check()]), [
      true,
      true,
    ])
    assert.equal(fetchToken.mock.callCount(), 1)
  })

  it('fails when commercetools rejects the API client', async () => {
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ error: 'invalid_client' }, { status: 401 })
    )
    assert.equal(
      await new CommercetoolsClientToken(config as never).check(),
      false
    )
  })
})
